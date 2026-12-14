import { StartupCue, type StartupBeat } from '@m3n/score-renderer/startup-cue'

export function startSightReadingCountIn(context: AudioContext | undefined, bpm: number,
  onBeat: (beat: StartupBeat | null) => void, onStart: () => void) {
  let cancelled = false
  let cue: StartupCue | undefined
  const closeContext = () => {
    if (context && context.state !== 'closed') void context.close().catch(() => {})
  }

  const play = (audio?: AudioContext) => {
    if (cancelled || cue) return
    window.clearTimeout(fallback)
    try { cue = new StartupCue(audio) } catch { cue = new StartupCue() }
    if (!audio) closeContext()
    void cue.play(bpm, onBeat).then(() => {
      closeContext()
      if (!cancelled) onStart()
    })
  }

  // A blocked or unavailable audio output still runs the shared visual cue.
  const fallback = context ? window.setTimeout(() => play(), 200) : undefined
  if (context) void context.resume().then(() => play(context.state === 'running' ? context : undefined), () => play())
  else play()
  return () => {
    cancelled = true
    window.clearTimeout(fallback)
    cue?.cancel()
    closeContext()
  }
}

// Schedule a short click ahead on the audio clock. Visual timing remains usable
// when the browser blocks audio or suspends the context.
export function startPracticeClicks(context: AudioContext | undefined, bpm: number, origin: number) {
  if (!context) return
  const period = 60000 / bpm
  let next = origin
  const tick = () => {
    const now = performance.now()
    while (next < now - 50) next += period
    if (next > now + 100 || context.state !== 'running' || !context.createOscillator) return
    const time = context.currentTime + Math.max(0, next - now) / 1000
    next += period
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = 1050
    gain.gain.setValueAtTime(.16, time)
    gain.gain.exponentialRampToValueAtTime(.001, time + .045)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(time)
    oscillator.stop(time + .05)
  }
  tick()
  const timer = window.setInterval(tick, 30)
  return () => window.clearInterval(timer)
}
