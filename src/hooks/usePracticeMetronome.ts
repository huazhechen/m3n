import { useEffect, useRef, useState } from 'react'
import { scorePlaybackCoordinator } from '@m3n/score-renderer/view'
import { PracticeMetronome, type BeatSound } from '../lib/practice-metronome'
import { addPracticeTime, PRACTICE_TIME_KEY, readPracticeDays } from '../lib/practice-time'

const TEMPO_KEY = 'm3n:metronome-bpm'

function readTempo() {
  try {
    const value = Number(localStorage.getItem(TEMPO_KEY))
    if (Number.isInteger(value) && value >= 10 && value <= 360) return value
  } catch { /* Use the default when local storage is unavailable. */ }
  return 60
}

function defaultAccents(beats: number): BeatSound[] { return Array.from({ length: beats }, (_, index): BeatSound => index === 0 || (beats === 6 && index === 3) ? 'strong' : 'weak') }

export function usePracticeMetronome() {
  const [bpm, setBpm] = useState(readTempo)
  const [accents, setAccents] = useState<BeatSound[]>(defaultAccents(4))
  const [running, setRunning] = useState(false)
  const [starting, setStarting] = useState(false)
  const [activeBeat, setActiveBeat] = useState(-1)
  const [days, setDays] = useState(readPracticeDays)
  const [error, setError] = useState('')
  const engine = useRef<PracticeMetronome | null>(null)
  const recordedAt = useRef<number | null>(null)
  const recordedAudio = useRef(0)
  const daysRef = useRef(days)
  const stopRef = useRef<() => void>(() => {})
  const lease = useRef({ stop: () => stopRef.current() })
  const settings = { bpm, accents }
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const saveTime = () => {
    const now = Date.now()
    if (recordedAt.current !== null) {
      const audio = engine.current?.elapsedSeconds ?? recordedAudio.current
      const duration = Math.max(0, Math.min(now - recordedAt.current, (audio - recordedAudio.current) * 1000))
      recordedAudio.current = audio
      const updated = addPracticeTime(daysRef.current, now - duration, now)
      daysRef.current = updated
      setDays(updated)
      try { localStorage.setItem(PRACTICE_TIME_KEY, JSON.stringify(updated)) } catch { setError('浏览器未允许本地保存，练习时间暂存于本次页面。') }
      recordedAt.current = now
    }
  }
  const stop = () => {
    saveTime()
    recordedAt.current = null
    engine.current?.stop()
    engine.current = null
    scorePlaybackCoordinator.release(lease.current)
    setRunning(false)
    setStarting(false)
    setActiveBeat(-1)
  }
  stopRef.current = stop
  const start = async () => {
    if (engine.current) return
    scorePlaybackCoordinator.claim(lease.current)
    setError('')
    setStarting(true)
    let current: PracticeMetronome | null = null
    try {
      current = new PracticeMetronome(settingsRef.current, setActiveBeat, () => stopRef.current())
      engine.current = current
      await current.start()
      if (engine.current !== current) { current.stop(); return }
      current.update(settingsRef.current)
      recordedAt.current = Date.now()
      recordedAudio.current = current.elapsedSeconds
      setRunning(true)
      setStarting(false)
      return true
    } catch (cause) {
      if (engine.current !== current) { current?.stop(); return false }
      stop()
      current?.stop()
      setError(cause instanceof Error ? cause.message : '无法启动音频，请重试。')
      return false
    }
  }
  useEffect(() => {
    try { localStorage.setItem(TEMPO_KEY, String(bpm)) } catch { /* Keep tempo controls usable without storage. */ }
  }, [bpm])
  useEffect(() => { engine.current?.update({ bpm, accents }) }, [bpm, accents])
  useEffect(() => {
    const playbackLease = lease.current
    const timer = setInterval(() => {
      if (recordedAt.current !== null && !engine.current?.running) stop()
      else saveTime()
    }, 1000)
    // The transport owns foreground/background handoff; do not stop it before
    // its visibility listener has a chance to recover a suspended context.
    const onVisibilityChange = () => saveTime()
    document.addEventListener('visibilitychange', onVisibilityChange)
    const onPageHide = () => stopRef.current()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', onPageHide)
      saveTime()
      recordedAt.current = null
      engine.current?.stop()
      engine.current = null
      scorePlaybackCoordinator.release(playbackLease)
    }
  }, [])
  return { bpm, setBpm, accents, setAccents, defaultAccents, running, starting, activeBeat, setActiveBeat, days, error, start, stop }
}

export type PracticeController = ReturnType<typeof usePracticeMetronome>
