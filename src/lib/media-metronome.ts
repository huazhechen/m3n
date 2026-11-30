import { metronomeWave, type MetronomeSettings } from './metronome-sound'

/** Native media transport for iPad/iPhone, independent of background JS scheduling. */
export class MediaMetronome {
  private audio = new Audio()
  private url = ''
  private animation = 0
  private changeTimer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  private changing = false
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
    this.audio.loop = true
    this.audio.preload = 'auto'
    this.audio.setAttribute('playsinline', '')
    this.audio.onplaying = () => { if (!this.stopped && this.countingAt === null) this.countingAt = performance.now() }
    this.audio.onwaiting = () => this.freezeTime()
    this.audio.onpause = () => {
      this.freezeTime()
      if (!this.stopped && !this.changing) this.onInterrupted()
    }
    this.audio.onerror = () => { if (!this.stopped) { this.freezeTime(); this.onInterrupted() } }
  }
  private freezeTime() {
    if (this.countingAt !== null) this.seconds += (performance.now() - this.countingAt) / 1000
    this.countingAt = null
  }
  private load(settings: MetronomeSettings, firstBeat: number) {
    this.freezeTime()
    this.changing = true
    const wave = metronomeWave(settings)
    const previous = this.url
    this.url = URL.createObjectURL(wave.blob)
    this.settings = settings
    this.beatDuration = wave.beatDuration
    this.audio.onloadedmetadata = () => { this.audio.currentTime = firstBeat * this.beatDuration }
    this.audio.src = this.url
    if (previous) URL.revokeObjectURL(previous)
    // Call play synchronously from the user's initial tap to satisfy iOS activation.
    return this.audio.play().then(() => { this.changing = false })
  }
  async start() {
    await this.load(this.settings, 0)
    if (this.stopped) return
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
      void this.load(settings, firstBeat).catch(() => { if (!this.stopped) this.onInterrupted() })
    }, Math.max(0, (next * this.beatDuration - this.audio.currentTime) * 1000))
  }
  // Native media emits playing/waiting/pause even when Web Audio is suspended.
  // Use monotonic time between those events: currentTime wraps at each media loop.
  get elapsedSeconds() { return this.seconds + (this.countingAt === null ? 0 : (performance.now() - this.countingAt) / 1000) }
  get running() { return !this.stopped && !this.audio.paused && !this.audio.error }
  stop() {
    if (this.stopped) return
    this.freezeTime()
    this.stopped = true
    clearTimeout(this.changeTimer)
    cancelAnimationFrame(this.animation)
    this.audio.onplaying = this.audio.onwaiting = this.audio.onpause = this.audio.onerror = this.audio.onloadedmetadata = null
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
