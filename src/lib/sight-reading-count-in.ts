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
