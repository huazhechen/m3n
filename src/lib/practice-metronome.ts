import { MediaMetronome } from './media-metronome'
import { fillMetronomeBar, type MetronomeSettings } from './metronome-sound'
export type { BeatSound, MetronomeSettings } from './metronome-sound'
type Loop = { source: AudioBufferSourceNode; time: number; beatDuration: number; firstBeat: number; beats: number }

/** The audio thread loops a whole bar, even when background JS timers are throttled. */
class WebAudioMetronome {
  private context: AudioContext
  private output: GainNode
  private playRequest = 0
  private animation = 0
  private startedAt: number | null = null
  private stopped = false
  private seconds = 0
  private loops: Loop[] = []
  private settings: MetronomeSettings
  private onBeat: (beat: number) => void
  constructor(settings: MetronomeSettings, onBeat: (beat: number) => void, onInterrupted: () => void = () => {}) {
    this.settings = settings
    this.onBeat = onBeat
    this.context = new AudioContext()
    this.output = this.context.createGain()
    this.output.gain.value = 0
    this.output.connect(this.context.destination)
    this.context.onstatechange = () => {
      if (this.startedAt !== null && !this.stopped && this.context.state !== 'running') onInterrupted()
    }
  }
  async start(position = 0) {
    const request = ++this.playRequest
    await this.context.resume()
    if (this.stopped || request !== this.playRequest) return
    if (this.context.state !== 'running') throw new Error('音频未能启动，请再次点击开始。')
    this.startedAt = this.context.currentTime + .03
    const beatDuration = Math.round(this.context.sampleRate * 60 / this.settings.bpm) / this.context.sampleRate
    this.loops.push(this.createLoop(this.startedAt, Math.floor(position / beatDuration), position % beatDuration))
    const animate = () => {
      const loop = this.currentLoop()
      if (loop && this.context.currentTime >= loop.time) {
        const beat = Math.floor((this.context.currentTime - loop.time) / loop.beatDuration)
        this.onBeat((loop.firstBeat + beat) % loop.beats)
      }
      this.animation = requestAnimationFrame(animate)
    }
    this.animation = requestAnimationFrame(animate)
  }
  update(settings: MetronomeSettings) {
    if (this.stopped || (settings.bpm === this.settings.bpm && settings.accents.length === this.settings.accents.length && settings.accents.every((value, index) => value === this.settings.accents[index]))) return
    const current = this.currentLoop()
    this.settings = settings
    if (!current) return
    // Replace any queued change and switch on the next beat of the audible loop.
    for (const loop of this.loops) {
      if (loop !== current) { loop.source.stop(); loop.source.disconnect() }
    }
    const steps = Math.max(0, Math.ceil((this.context.currentTime + .01 - current.time) / current.beatDuration))
    const time = current.time + steps * current.beatDuration
    const firstBeat = settings.accents.length === current.beats ? (current.firstBeat + steps) % current.beats : 0
    const next = this.createLoop(time, firstBeat)
    current.source.stop(time)
    this.loops = [current, next]
  }
  private currentLoop() {
    while (this.loops.length > 1 && this.loops[1]!.time <= this.context.currentTime) this.loops.shift()
    return this.loops[0]
  }
  private createLoop(time: number, firstBeat: number, offset = 0): Loop {
    const sampleRate = this.context.sampleRate
    const beatFrames = Math.round(sampleRate * 60 / this.settings.bpm)
    const beats = this.settings.accents.length
    const buffer = this.context.createBuffer(1, beatFrames * beats, sampleRate)
    const data = buffer.getChannelData(0)
    fillMetronomeBar(data, this.settings, sampleRate)
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.connect(this.output)
    source.onended = () => source.disconnect()
    const beatDuration = beatFrames / sampleRate
    source.start(time, firstBeat * beatDuration + offset)
    return { source, time: time - offset, beatDuration, firstBeat, beats }
  }
  /** Audio time stops advancing when the browser suspends the context. */
  get elapsedSeconds() { return this.seconds + (this.startedAt === null ? 0 : Math.max(0, this.context.currentTime - this.startedAt)) }
  get position() {
    const loop = this.currentLoop()
    return loop ? (loop.firstBeat * loop.beatDuration + Math.max(0, this.context.currentTime - loop.time)) % (loop.beats * loop.beatDuration) : 0
  }
  get beats() { return this.currentLoop()?.beats ?? this.settings.accents.length }
  get beatDurationSeconds() { return this.currentLoop()?.beatDuration ?? Math.round(this.context.sampleRate * 60 / this.settings.bpm) / this.context.sampleRate }
  set muted(value: boolean) { this.output.gain.value = value ? 0 : 1 }
  prepare(settings: MetronomeSettings) { this.settings = settings }
  get running() { return !this.stopped && this.startedAt !== null && this.context.state === 'running' }
  pause() {
    ++this.playRequest
    this.muted = true
    this.seconds = this.elapsedSeconds
    this.startedAt = null
    cancelAnimationFrame(this.animation)
    for (const loop of this.loops) { loop.source.stop(); loop.source.disconnect() }
    this.loops = []
  }
  stop() {
    if (this.stopped) return
    this.pause()
    this.stopped = true
    this.context.onstatechange = null
    this.output.disconnect()
    void this.context.close().catch(() => {})
  }
}

/** Foreground Web Audio and background native media share one practice session. */
export class PracticeMetronome {
  private web: WebAudioMetronome | null = null
  private media: MediaMetronome | null = null
  private player: WebAudioMetronome | MediaMetronome
  private settings: MetronomeSettings
  private onInterrupted: () => void
  private stopped = false
  private started = false
  private transitioning = false
  private seconds = 0
  private baseline = 0
  private startPromise: Promise<void> | null = null
  private primed: Promise<void> = Promise.resolve()
  constructor(settings: MetronomeSettings, onBeat: (beat: number) => void, onInterrupted: () => void = () => {}) {
    this.settings = settings
    this.onInterrupted = onInterrupted
    if (typeof Audio !== 'undefined') this.media = new MediaMetronome(settings, onBeat, () => {
      if (!this.stopped && !this.transitioning && this.player === this.media) this.onInterrupted()
    })
    if (typeof AudioContext !== 'undefined') {
      try {
        this.web = new WebAudioMetronome(settings, onBeat, () => {
          if (!this.started || this.stopped || this.player !== this.web) return
          if (typeof document !== 'undefined' && document.hidden && this.media) void this.reconcile()
          else if (!this.transitioning) this.onInterrupted()
        })
      } catch { /* Keep the native transport usable if Web Audio construction fails. */ }
    }
    const player = this.web ?? this.media
    if (!player) throw new Error('当前浏览器不支持音频播放。')
    this.player = player
  }
  private visibilityChanged = () => { void this.reconcile() }
  start() {
    // Repeated clicks or callers share the same startup, never another looping source.
    if (this.stopped) return Promise.resolve()
    this.startPromise ??= this.beginStart()
    return this.startPromise
  }
  private async beginStart() {
    // Both permission requests originate in the initial click, before any await.
    if (this.web && this.media) this.primed = this.media.prime().catch(() => {})
    const starting = this.player === this.media ? this.media.start(0, true) : this.player.start()
    try {
      await starting
      await this.primed
      if (!this.stopped && this.player === this.web && !this.web?.running && !(typeof document !== 'undefined' && document.hidden)) {
        this.web?.pause()
        await this.web?.start()
      }
    }
    catch (error) {
      if (!this.media || this.player === this.media || this.stopped) throw error
      await this.primed
      this.web?.pause()
      this.player = this.media
      await this.media.start(0, true)
    }
    if (this.stopped) return
    // Only the selected transport may become audible, including native fallback.
    if (this.player !== this.web) this.web?.pause()
    if (this.player !== this.media) this.media?.pause()
    this.player.muted = false
    this.started = true
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.visibilityChanged)
    await this.reconcile()
  }
  private async reconcile() {
    if (!this.started || this.stopped || this.transitioning || !this.web || !this.media || typeof document === 'undefined') return
    this.transitioning = true
    try {
      // Read visibility again after each asynchronous handoff, so rapid app switching
      // never lets an obsolete request become the final active transport.
      while (!this.stopped) {
        const target: WebAudioMetronome | MediaMetronome = document.hidden ? this.media : this.web
        if (target === this.player) break
        const previous = this.player
        const position = () => previous.beats === this.settings.accents.length
          ? previous.position / previous.beatDurationSeconds * target.beatDurationSeconds : 0
        try {
          if (target === this.media) await this.primed
          if (this.stopped) return
          target.prepare(this.settings)
          if (target === this.media) await this.media.start(position(), true)
          else await target.start(position())
          if (this.stopped) { target.pause(); return }
        } catch {
          target.pause()
          // Keep the current audible backend if the replacement is blocked.
          if (!previous.running) this.onInterrupted()
          break
        }
        this.seconds = this.elapsedSeconds
        if (target === this.media) this.media.align(position())
        previous.pause()
        target.muted = false
        this.player = target
        this.baseline = target.elapsedSeconds
        target.update(this.settings)
      }
    } finally { this.transitioning = false }
  }
  update(settings: MetronomeSettings) {
    if (this.stopped) return
    this.settings = settings
    this.player.update(settings)
    // Prepare the native track while the page is visible, rather than generating it
    // after iOS has already begun suspending JavaScript.
    if (!this.transitioning && this.player !== this.media) this.media?.prepare(settings)
  }
  get elapsedSeconds() { if (this.stopped) return this.seconds; return this.seconds + Math.max(0, this.player.elapsedSeconds - this.baseline) }
  get running() { return !this.stopped && (this.transitioning || this.player.running) }
  stop() {
    if (this.stopped) return
    this.seconds = this.elapsedSeconds
    this.stopped = true
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.visibilityChanged)
    this.web?.stop()
    this.media?.stop()
  }
}
