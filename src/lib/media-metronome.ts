import { metronomeWave, type MetronomeSettings } from './metronome-sound'

/** A reusable native media transport, primed in the initial user gesture. */
export class MediaMetronome {
  private audio = new Audio()
  private url = ''
  private animation = 0
  private changeTimer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  private changing = false
  private wanted = false
  private priming = false
  private seconds = 0
  private countingAt: number | null = null
  private beatDuration = 0
  private settings: MetronomeSettings
  private onBeat: (beat: number) => void
  private onInterrupted: () => void
  constructor(settings: MetronomeSettings, onBeat: (beat: number) => void, onInterrupted: () => void) {
    this.settings = settings
    this.onBeat = onBeat
    this.onInterrupted = onInterrupted
    this.audio.muted = true
    this.audio.loop = true
    this.audio.preload = 'auto'
    this.audio.setAttribute('playsinline', '')
    this.audio.onplaying = () => {
      if (!this.wanted || this.stopped) {
        this.audio.muted = true
        if (!this.priming) this.audio.pause()
        return
      }
      if (this.countingAt === null) this.countingAt = performance.now()
    }
    this.audio.onwaiting = () => this.freezeTime()
    this.audio.onpause = () => {
      // A queued pause event from priming must not interrupt a subsequent play.
      if (!this.audio.paused) return
      this.freezeTime()
      if (this.wanted && !this.stopped && !this.changing) this.onInterrupted()
    }
    this.audio.onerror = () => { if (this.wanted && !this.stopped) { this.freezeTime(); this.onInterrupted() } }
  }
  private freezeTime() {
    if (this.countingAt !== null) this.seconds += (performance.now() - this.countingAt) / 1000
    this.countingAt = null
  }
  prepare(settings = this.settings) {
    if (this.stopped) return
    if (this.url && settings.bpm === this.settings.bpm && settings.accents.length === this.settings.accents.length && settings.accents.every((value, index) => value === this.settings.accents[index])) return
    const wave = metronomeWave(settings)
    const previous = this.url
    this.url = URL.createObjectURL(wave.blob)
    this.settings = settings
    this.beatDuration = wave.beatDuration
    this.audio.src = this.url
    if (previous) URL.revokeObjectURL(previous)
  }
  /** Muted priming requests media permission without adding another audible click. */
  async prime() {
    this.prepare()
    this.audio.muted = true
    this.priming = true
    try { await this.audio.play() }
    finally { this.priming = false; this.audio.muted = true; this.audio.pause() }
  }
  private seek(position: number) {
    const seek = () => { this.audio.currentTime = position }
    if (this.audio.readyState >= 1) seek()
    else this.audio.onloadedmetadata = seek
  }
  async start(position = 0, muted = false) {
    if (this.stopped) return
    this.prepare()
    this.audio.muted = muted
    this.changing = true
    this.wanted = true
    this.seek(position)
    try { await this.audio.play() }
    finally { this.changing = false }
    if (this.stopped || !this.wanted) { this.audio.muted = true; this.audio.pause(); return }
    cancelAnimationFrame(this.animation)
    const animate = () => {
      this.onBeat(Math.floor(this.audio.currentTime / this.beatDuration) % this.settings.accents.length)
      this.animation = requestAnimationFrame(animate)
    }
    this.animation = requestAnimationFrame(animate)
  }
  update(settings: MetronomeSettings) {
    clearTimeout(this.changeTimer)
    if (this.stopped || (settings.bpm === this.settings.bpm && settings.accents.length === this.settings.accents.length && settings.accents.every((value, index) => value === this.settings.accents[index]))) return
    const next = Math.floor(this.audio.currentTime / this.beatDuration) + 1
    const firstBeat = settings.accents.length === this.settings.accents.length ? next % settings.accents.length : 0
    this.changeTimer = setTimeout(() => {
      if (this.stopped) return
      this.freezeTime()
      this.changing = true
      this.prepare(settings)
      void this.start(firstBeat * this.beatDuration).catch(() => { if (!this.stopped) this.onInterrupted() })
    }, Math.max(0, (next * this.beatDuration - this.audio.currentTime) * 1000))
  }
  set muted(value: boolean) { this.audio.muted = value }
  align(position: number) { this.seek(position) }
  get beats() { return this.settings.accents.length }
  get beatDurationSeconds() { return this.beatDuration }
  get position() { return this.audio.currentTime % (this.beatDuration * this.settings.accents.length) }
  get elapsedSeconds() { return this.seconds + (this.countingAt === null ? 0 : (performance.now() - this.countingAt) / 1000) }
  get running() { return !this.stopped && this.wanted && !this.audio.paused && !this.audio.error }
  pause() {
    this.wanted = false
    this.audio.muted = true
    this.freezeTime()
    clearTimeout(this.changeTimer)
    cancelAnimationFrame(this.animation)
    this.audio.pause()
  }
  stop() {
    if (this.stopped) return
    this.stopped = true
    this.pause()
    this.audio.onplaying = this.audio.onwaiting = this.audio.onpause = this.audio.onerror = this.audio.onloadedmetadata = null
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
