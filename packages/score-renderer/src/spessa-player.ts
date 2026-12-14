import limiterUrl from './output-limiter.worklet.js?worker&url'
import { createPlaybackOutput } from './playback-output.js'
import { BasicMIDI } from 'spessasynth_core'
import { Sequencer, WorkletSynthesizer } from 'spessasynth_lib' 
import processorUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'
import { loadSampledTone, type PlaybackTone } from './playback-tones.js'
import { preparePianoVelocity } from './piano-velocity.js'
import { createSyntheticSoundFont } from './synthetic-soundfont.js'
import { Metronome, buildMetronomeBeats, extractUnpitchedBeats, initialBeatDurationSeconds, initialBeatPadding } from './metronome.js'
import { StartupCue, type StartupBeat } from './startup-cue.js'
import { DEFAULT_PLAYBACK_VELOCITY } from '@m3n/notation'

import { seekTimeAtProgress, playbackRateAtBpm } from './playback-transport.js'
export { seekTimeAtProgress, playbackRateAtBpm, transposeMidiData } from './playback-transport.js'

type PlayerListener = {
  onEnded: () => void
  onTime: (seconds: number, duration: number) => void
  onStartupBeat?: (beat: StartupBeat | null, seconds: number) => void
  resumeTime?: (seconds: number) => number
}

async function preparePlaybackBank(tone: PlaybackTone) {
  if (tone === 'synth') return createSyntheticSoundFont()
  const bank = await loadSampledTone(tone)
  return tone === 'piano' ? preparePianoVelocity(bank) : bank
}

async function preparePlaybackSynth(context: AudioContext, tone: PlaybackTone) {
  const bank = await preparePlaybackBank(tone)
  await Promise.all([context.audioWorklet.addModule(processorUrl), context.audioWorklet.addModule(limiterUrl)])
  const synth = new WorkletSynthesizer(context)
  try {
    const output = createPlaybackOutput(context, tone)
    synth.connect(output.input)
    await synth.soundBankManager.addSoundBank(bank, tone)
    await synth.isReady
    return { synth, output }
  } catch (error) {
    synth.destroy()
    throw error
  }
}

/** Play notes and chords through the same sampled banks and output chain as scores. */
export async function createNotePlayback(context: AudioContext, tone: PlaybackTone) {
  const { synth } = await preparePlaybackSynth(context, tone)
  function voice(channel: number) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let activeNotes: readonly number[] = []
    const stop = () => {
      clearTimeout(timer)
      for (const note of activeNotes) synth.noteOff(channel, note)
      activeNotes = []
    }
    const play = (notes: number | readonly number[], velocity?: number | readonly number[], durationMs?: number) => {
      stop()
      activeNotes = typeof notes === 'number' ? [notes] : notes
      const chord = activeNotes.length > 1
      activeNotes.forEach((note, i) => {
        const level = typeof velocity === 'number' ? velocity : velocity?.[i]
        synth.noteOn(channel, note, level ?? (chord ? 60 : DEFAULT_PLAYBACK_VELOCITY))
      })
      timer = setTimeout(stop, durationMs ?? (chord ? 470 : 240))
    }
    return { play, stop }
  }
  const melody = voice(0)
  const bass = voice(1)
  const stop = () => { melody.stop(); bass.stop() }
  return {
    play(notes: number | readonly number[], velocity?: number | readonly number[], durationMs?: number,
      root?: { pitch: number; velocity: number; durationMs: number }) {
      if (root) bass.play(root.pitch, root.velocity, root.durationMs)
      melody.play(notes, velocity, durationMs)
    },
    stop,
    destroy() { stop(); synth.destroy() },
  }
}

export class SpessaPlayer {
  private animationFrame = 0
  private readonly context: AudioContext
  private readonly synth: WorkletSynthesizer
  private readonly sequencer: Sequencer
  private readonly listener: PlayerListener
  private readonly metronome: Metronome
  private rhythm?: Metronome
  private rhythmPlaying = false
  private metronomeEnabled = false
  private metronomePlaying = false
  private playToken = 0
  private toneVersion = 0
  private destroyed = false
  private dynamicsEnabled = true
  private resumeFromNextEvent = false
  private requestedSeek: number | undefined
  private inFlightSeek: number | undefined
  private readonly seekWaiters = new Set<() => void>()
  private readonly startup: StartupCue
  private readonly soundBanks = new Map<PlaybackTone, Promise<void>>()

  private constructor(context: AudioContext, synth: WorkletSynthesizer, sequencer: Sequencer, listener: PlayerListener, metronome: Metronome, private readonly initialBpm: number, tone: PlaybackTone, private readonly output: ReturnType<typeof createPlaybackOutput>, paddingBeats: number) {
    this.soundBanks.set(tone, Promise.resolve())
    this.startup = new StartupCue(context, paddingBeats)
    this.context = context
    this.synth = synth
    this.sequencer = sequencer
    this.listener = listener
    this.metronome = metronome
    this.sequencer.eventHandler.addEvent('timeChange', 'm3n-transport', time => {
      if (this.destroyed) return
      if (this.inFlightSeek !== undefined) {
        // setTime is asynchronous. Only its acknowledgement can establish a
        // new audio-clock anchor; coalesce further drags while it is pending.
        if (Math.abs(time - this.inFlightSeek) > 0.005) return
        this.inFlightSeek = undefined
        if (this.requestedSeek !== undefined && Math.abs(this.requestedSeek - time) > 0.005) {
          this.dispatchSeek(); return
        }
        this.requestedSeek = undefined
        for (const resolve of this.seekWaiters) resolve()
        this.seekWaiters.clear()
      }
      this.syncMetronome()
      this.emitProgress()
    })
    this.sequencer.eventHandler.addEvent('songEnded', 'm3n-player', () => {
      this.stopProgressLoop()
      this.stopMetronome()
      this.listener.onTime(this.sequencer.duration, this.sequencer.duration)
      this.listener.onEnded()
    })
  }

  static async create(midi: ArrayBuffer, listener: PlayerListener, transpose = 0, tone: PlaybackTone = 'synth', context = new AudioContext()) {
    let synth: WorkletSynthesizer | undefined
    let sequencer: Sequencer | undefined
    try {
      const playback = await preparePlaybackSynth(context, tone)
      synth = playback.synth
      const { output } = playback
      const parsedSequence = BasicMIDI.fromArrayBuffer(midi)
      const rhythmBeats = extractUnpitchedBeats(parsedSequence)
      sequencer = new Sequencer(synth, { skipToFirstNoteOn: false })
      const transport = sequencer
      await new Promise<void>((resolve, reject) => {
        const clean = () => {
          transport.eventHandler.removeEvent('timeChange', 'm3n-ready')
          transport.eventHandler.removeEvent('midiError', 'm3n-ready')
        }
        transport.eventHandler.addEvent('timeChange', 'm3n-ready', () => { clean(); resolve() })
        transport.eventHandler.addEvent('midiError', 'm3n-ready', error => { clean(); reject(new Error(String(error))) })
        transport.loadNewSongList([{ binary: rhythmBeats.length ? parsedSequence.writeMIDI() : midi, fileName: 'm3n-score.mid' }])
      })
      const player = new SpessaPlayer(
        context,
        synth,
        sequencer,
        listener,
        new Metronome(context, buildMetronomeBeats(parsedSequence), 0, 0, output.metronomeInput),
        60 / initialBeatDurationSeconds(parsedSequence), tone, output, initialBeatPadding(parsedSequence),
      )
      if (rhythmBeats.length) player.rhythm = new Metronome(context, rhythmBeats, 0, 0, output.metronomeInput)
      player.setTranspose(transpose)
      return player
    } catch (error) {
      sequencer?.pause()
      synth?.destroy()
      if (context.state !== 'closed') await context.close().catch(() => {})
      throw error
    }
  }

  get paused() {
    return this.sequencer.paused && !this.startup.active
  }

  get duration() {
    return this.sequencer.duration
  }

  async play() {
    const token = ++this.playToken
    await this.context.resume()
    if (token !== this.playToken || this.destroyed) return
    if (this.sequencer.currentTime >= this.sequencer.duration - 0.02) this.seek(0)
    await this.waitForSeek()
    if (token !== this.playToken || this.destroyed) return
    if (this.resumeFromNextEvent) {
      const current = Math.max(0, this.sequencer.currentTime)
      const next = this.listener.resumeTime?.(current) ?? current
      this.resumeFromNextEvent = false
      if (next !== current) this.seek(next / this.sequencer.duration)
      await this.waitForSeek()
      if (token !== this.playToken || this.destroyed) return
    }
    let cuePosition = Math.max(0, this.sequencer.currentTime)
    if (cuePosition === 0) {
      await this.startup.play(this.initialBpm * this.sequencer.playbackRate, beat => this.listener.onStartupBeat?.(beat, cuePosition))
    }
    await this.waitForSeek()
    if (token !== this.playToken || this.destroyed) return
    // A selection during count-in or pickup padding cancels the cue and wins.
    cuePosition = Math.max(0, this.sequencer.currentTime)
    // Seeking while paused can snap the core clock to the next MIDI event.
    // Start then re-anchor in the same worklet message batch to retain silence.
    this.sequencer.play()
    if (Math.abs(this.sequencer.currentTime - cuePosition) > 0.005) {
      this.seek(cuePosition / this.sequencer.duration)
      await this.waitForSeek()
      if (token !== this.playToken || this.destroyed) return
    }
    this.listener.onTime(Math.max(0, this.sequencer.currentTime), this.sequencer.duration)
    this.syncMetronome()
    this.startProgressLoop()
  }

  pause() {
    if (!this.startup.active && !this.sequencer.paused) this.resumeFromNextEvent = true
    this.playToken += 1
    this.startup.cancel()
    this.stopMetronome()
    this.sequencer.pause()
    this.stopProgressLoop()
  }

  seek(progress: number) {
    if (this.destroyed) return
    this.resumeFromNextEvent = false
    this.startup.cancel()
    this.stopMetronome()
    this.requestedSeek = seekTimeAtProgress(this.sequencer.duration, progress)
    if (this.inFlightSeek === undefined) this.dispatchSeek()
    this.emitProgress()
  }

  private dispatchSeek() {
    this.inFlightSeek = this.requestedSeek
    if (this.inFlightSeek !== undefined) this.sequencer.currentTime = this.inFlightSeek
  }

  private waitForSeek() {
    return this.requestedSeek === undefined ? Promise.resolve() : new Promise<void>(resolve => this.seekWaiters.add(resolve))
  }

  private stopMetronome() {
    this.rhythmPlaying = false
    this.rhythm?.stop()
    this.metronomePlaying = false
    this.metronome.stop()
  }

  private syncMetronome() {
    if (this.destroyed || this.requestedSeek !== undefined || this.sequencer.paused) {
      this.stopMetronome(); return
    }
    if (this.rhythm && !this.rhythmPlaying) {
      this.rhythmPlaying = true
      this.rhythm.start(this.sequencer.currentTime, this.sequencer.playbackRate, false,
        () => ({ time: this.sequencer.currentTime, rate: this.sequencer.playbackRate }))
    }
    if (!this.metronomeEnabled) {
      this.metronomePlaying = false
      this.metronome.stop()
      return
    }
    // Clock notifications do not begin a new transport session. Restarting at
    // the same beat can replay its attack; the scheduler already reads this clock.
    if (this.metronomePlaying) return
    this.metronomePlaying = true
    this.metronome.start(this.sequencer.currentTime, this.sequencer.playbackRate, false,
      () => ({ time: this.sequencer.currentTime, rate: this.sequencer.playbackRate }))
  }

  /** Tune active and future melodic voices without touching the MIDI clock or note-off keys. */
  setTranspose(semitones: number) {
    if (this.destroyed || !Number.isFinite(semitones)) return
    const shift = Math.max(-12, Math.min(12, Math.trunc(semitones)))
    // keyShift cuts sounding notes in SpessaSynth. System fineTune accepts cents
    // beyond one semitone, updates held notes and leaves percussion untouched.
    this.synth.setSystemParameter('fineTune', shift * 100)
  }

  /** Keep the current bank sounding while another bank downloads and decodes. */
  async setTone(tone: PlaybackTone) {
    const version = ++this.toneVersion
    let preparation = this.soundBanks.get(tone)
    if (!preparation) {
      preparation = (async () => {
        const data = await preparePlaybackBank(tone)
        if (this.destroyed) return
        await this.synth.soundBankManager.addSoundBank(data, tone)
      })()
      this.soundBanks.set(tone, preparation)
      void preparation.catch(() => { if (this.soundBanks.get(tone) === preparation) this.soundBanks.delete(tone) })
    }
    await preparation
    if (this.destroyed || version !== this.toneVersion) return
    const manager = this.synth.soundBankManager
    // Existing voices keep their samples; subsequent notes use the selected bank.
    manager.priorityOrder = [tone, ...manager.priorityOrder.filter(id => id !== tone)]
    this.output.setTone(tone)
  }

  setTempo(bpm: number) {
    const rate = playbackRateAtBpm(bpm, this.initialBpm)
    if (rate !== this.sequencer.playbackRate) this.stopMetronome()
    this.sequencer.playbackRate = rate
    this.startup.setTempo(this.initialBpm * this.sequencer.playbackRate)
    this.syncMetronome()
  }

  setMetronomeEnabled(enabled: boolean) {
    this.metronomeEnabled = enabled
    this.syncMetronome()
  }

  /** Change future attacks without replacing the sequence, clock or audio graph. */
  setDynamicsEnabled(enabled: boolean) {
    if (enabled === this.dynamicsEnabled || this.destroyed) return
    this.dynamicsEnabled = enabled
    for (const channel of [0, 1]) for (let note = 0; note < 128; note++) {
      if (enabled) this.synth.keyModifierManager.deleteModifier(channel, note)
      else this.synth.keyModifierManager.addModifier(channel, note, { velocity: DEFAULT_PLAYBACK_VELOCITY })
    }
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.toneVersion += 1
    this.playToken += 1
    this.startup.cancel()
    this.requestedSeek = this.inFlightSeek = undefined
    for (const resolve of this.seekWaiters) resolve()
    this.seekWaiters.clear()
    this.stopProgressLoop()
    this.stopMetronome()
    this.sequencer.pause()
    this.synth.destroy()
    if (this.context.state !== 'closed') void this.context.close().catch(() => {})
  }

  private emitProgress = () => {
    if (this.startup.active) return
    const playbackSeconds = this.requestedSeek ?? Math.max(0, this.sequencer.currentHighResolutionTime)
    this.listener.onTime(playbackSeconds, this.sequencer.duration)
  }

  private startProgressLoop() {
    this.stopProgressLoop()
    const tick = () => {
      this.emitProgress()
      this.animationFrame = requestAnimationFrame(tick)
    }
    this.animationFrame = requestAnimationFrame(tick)
  }

  private stopProgressLoop() {
    cancelAnimationFrame(this.animationFrame)
    this.animationFrame = 0
  }
}
