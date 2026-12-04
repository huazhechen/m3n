import { DEFAULT_PLAYBACK_VELOCITY, type ScorePerformance } from '@m3n/notation'
import { writePerformanceMidi } from '@m3n/score-core/playback'
import { BasicMIDI, KeyModifier, SoundBankLoader, SpessaSynthProcessor, SpessaSynthSequencer } from 'spessasynth_core'
import { createSyntheticSoundFont } from './synthetic-soundfont.js'
import { createPlaybackMastering } from './playback-mastering.js'
import { PeakLimiter } from './peak-limiter.js'
import { Metronome, buildMetronomeBeats, initialBeatDurationSeconds, extractUnpitchedBeats } from './metronome.js'
import { playbackRateAtBpm, seekTimeAtProgress } from './playback-transport.js'
import type { InstrumentTone, PlaybackTone } from './tone-catalog.js'

export { PLAYBACK_TONES, isPlaybackTone, type InstrumentTone, type PlaybackTone } from './tone-catalog.js'

type Listener = {
  onTime(seconds: number, duration: number): void
  onEnded(): void
  dynamicsEnabled?(): boolean
}

/** Core 4.3 replaces pausedTime with the next MIDI event during a seek.
 * Keep the requested clock even when seeking between events or inside a sustain. */
class NativeSequencer extends SpessaSynthSequencer {
  override get currentTime() { return super.currentTime }
  override set currentTime(time: number) {
    const paused = this.paused
    super.currentTime = time
    if (paused) this.pausedTime = time
    this.isFinished = false
  }
}

/** The same SoundFont engine as web playback, driven by native WebAudio. */
export class NativeSynthPlayer {
  private readonly synth: SpessaSynthProcessor
  private readonly sequencer: NativeSequencer
  private readonly source: ScriptProcessorNode
  private readonly limiter: ScriptProcessorNode
  private readonly mastering: ReturnType<typeof createPlaybackMastering>
  private readonly rhythm: Metronome
  private readonly metronome: Metronome
  private readonly initialBpm: number
  private metronomeEnabled = false
  private transpose = 0
  private readonly midi: BasicMIDI
  private tone: PlaybackTone | undefined
  private toneVersion = 0
  private playVersion = 0
  private timer: ReturnType<typeof setInterval> | undefined
  private disposed = false
  private connected = false
  private loaded = false
  private finishedAt: number | undefined
  private dynamicsEnabled = true

  constructor(performance: ScorePerformance, private readonly context: AudioContext, private readonly listener: Listener,
    private readonly loadTone: (tone: InstrumentTone) => Promise<ArrayBuffer>) {
    this.midi = BasicMIDI.fromArrayBuffer(writePerformanceMidi(performance))
    this.initialBpm = 60 / initialBeatDurationSeconds(this.midi)
    const beats = extractUnpitchedBeats(this.midi)
    // Removing percussion events invalidates the core sequencer's event indices.
    if (beats.length) this.midi.flush()
    this.synth = new SpessaSynthProcessor(context.sampleRate, { eventsEnabled: false })
    this.sequencer = new NativeSequencer(this.synth)
    this.sequencer.skipToFirstNoteOn = false
    this.sequencer.loopCount = 0
    this.mastering = createPlaybackMastering(context, 'piano')
    this.source = context.createScriptProcessor(1024, 0, 2)
    this.limiter = context.createScriptProcessor(1024, 2, 2)
    const peakLimiter = new PeakLimiter(context.sampleRate)
    this.source.onaudioprocess = ({ outputBuffer }) => {
      const left = outputBuffer.getChannelData(0), right = outputBuffer.getChannelData(1)
      left.fill(0)
      right.fill(0)
      if (!this.connected) return
      this.syncDynamics()
      for (let offset = 0; offset < left.length; offset += 128) {
        this.sequencer.processTick()
        this.synth.process(left, right, offset, Math.min(128, left.length - offset))
      }
    }
    this.limiter.onaudioprocess = ({ inputBuffer, outputBuffer }) => {
      peakLimiter.process(inputBuffer.getChannelData(0), inputBuffer.getChannelData(1),
        outputBuffer.getChannelData(0), outputBuffer.getChannelData(1))
    }
    this.mastering.output.connect(this.limiter)
    this.rhythm = new Metronome(context, beats, 0, 0, this.limiter)
    this.metronome = new Metronome(context, buildMetronomeBeats(this.midi), 0, 0, this.limiter)
  }

  async setTone(tone: PlaybackTone) {
    if (this.disposed) return false
    const request = ++this.toneVersion
    if (tone === this.tone) return true
    const data = tone === 'synth' ? createSyntheticSoundFont() : await this.loadTone(tone)
    await this.synth.processorInitialized
    if (this.disposed || request !== this.toneVersion) return false
    const bank = SoundBankLoader.fromArrayBuffer(data)
    const playing = this.connected && !this.sequencer.paused
    const position = this.sequencer.currentTime
    this.sequencer.pause()
    this.synth.stopAllChannels(true)
    this.synth.soundBankManager.addSoundBank(bank, 'active')
    if (!this.loaded) {
      this.sequencer.loadNewSongList([this.midi])
      this.sequencer.pause()
      this.loaded = true
    } else this.sequencer.currentTime = position
    this.applyTranspose()
    this.mastering.setTone(tone)
    this.tone = tone
    if (playing) this.sequencer.play()
    return true
  }

  async play(tone: PlaybackTone = 'piano') {
    if (this.disposed) return false
    if (this.connected) return true
    const request = ++this.playVersion
    // Resume synchronously in the tap handler, ahead of cloud downloads.
    const resume = this.context.resume()
    const [, ready] = await Promise.all([resume, this.setTone(tone)])
    if (!ready || this.disposed || request !== this.playVersion) return false
    this.syncDynamics()
    if (this.sequencer.isFinished) this.sequencer.currentTime = 0
    this.source.connect(this.mastering.input)
    this.limiter.connect(this.context.destination)
    this.connected = true
    this.finishedAt = undefined
    this.sequencer.play()
    this.syncClocks()
    this.timer = setInterval(() => {
      this.listener.onTime(this.sequencer.currentTime, this.sequencer.duration)
      if (!this.sequencer.isFinished) return
      this.finishedAt ??= this.context.currentTime
      // Drain queued audio and note releases before disconnecting the graph.
      const tail = this.context.currentTime - this.finishedAt
      if (tail >= 2 || this.synth.voiceCount === 0 && tail >= 2 * 1024 / this.context.sampleRate) {
        this.pause()
        this.listener.onTime(this.sequencer.duration, this.sequencer.duration)
        this.listener.onEnded()
      }
    }, 50)
    return true
  }

  pause() {
    this.playVersion++
    this.sequencer.pause()
    this.synth.stopAllChannels(true)
    this.rhythm.stop()
    this.metronome.stop()
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
    this.source.disconnect()
    this.limiter.disconnect()
    this.connected = false
  }

  get duration() { return this.midi.duration }
  get currentTime() { return this.loaded ? this.sequencer.currentTime : 0 }

  seek(progress: number) {
    if (this.disposed || !this.loaded || !Number.isFinite(progress)) return
    this.synth.stopAllChannels(true)
    this.sequencer.currentTime = seekTimeAtProgress(this.sequencer.duration, progress)
    this.applyTranspose()
    this.finishedAt = undefined
    if (this.connected) this.syncClocks()
    this.listener.onTime(this.sequencer.currentTime, this.sequencer.duration)
  }

  setTempo(bpm: number) {
    if (this.disposed) return
    this.sequencer.playbackRate = playbackRateAtBpm(bpm, this.initialBpm)
    if (this.connected) this.syncClocks()
  }

  setTranspose(semitones: number) {
    if (this.disposed || !Number.isFinite(semitones)) return
    this.transpose = Math.max(-12, Math.min(12, Math.trunc(semitones)))
    this.applyTranspose()
  }

  private applyTranspose() { this.synth.setSystemParameter('fineTune', this.transpose * 100) }

  setMetronomeEnabled(enabled: boolean) {
    this.metronomeEnabled = enabled
    if (this.connected) this.syncClocks()
  }

  private syncClocks() {
    const clock = () => ({ time: this.sequencer.currentTime, rate: this.sequencer.playbackRate })
    this.rhythm.start(this.sequencer.currentTime, this.sequencer.playbackRate, false, clock)
    if (this.metronomeEnabled) this.metronome.start(this.sequencer.currentTime, this.sequencer.playbackRate, false, clock)
    else this.metronome.stop()
  }

  destroy() {
    if (this.disposed) return
    this.disposed = true
    this.toneVersion++
    this.pause()
    this.source.onaudioprocess = null
    this.limiter.onaudioprocess = null
    this.mastering.input.disconnect()
    this.mastering.output.disconnect()
    this.synth.destroySynthProcessor()
    void Promise.resolve(this.context.close()).catch(() => {})
  }

  private syncDynamics() {
    const enabled = this.listener.dynamicsEnabled?.() !== false
    if (enabled === this.dynamicsEnabled) return
    this.dynamicsEnabled = enabled
    for (const channel of [0, 1]) for (let pitch = 0; pitch < 128; pitch++) {
      if (enabled) this.synth.keyModifierManager.deleteMapping(channel, pitch)
      else {
        const modifier = new KeyModifier()
        modifier.velocity = DEFAULT_PLAYBACK_VELOCITY
        this.synth.keyModifierManager.addMapping(channel, pitch, modifier)
      }
    }
  }
}
