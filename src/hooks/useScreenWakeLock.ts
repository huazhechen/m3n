import { useEffect, useState } from 'react'

/** Release pending and active locks on leave; regain a lock when the reader returns. */
export function useScreenWakeLock(enabled: boolean) {
  const supported = typeof navigator !== 'undefined' && typeof navigator.wakeLock?.request === 'function'
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!enabled || !supported) { setActive(false); return }
    let disposed = false
    let lock: WakeLockSentinel | undefined
    let requesting = false
    const acquire = async () => {
      if (disposed || document.visibilityState !== 'visible' || lock || requesting) return
      requesting = true
      try {
        const candidate = await navigator.wakeLock.request('screen')
        if (disposed || document.visibilityState !== 'visible') { await candidate.release(); return }
        lock = candidate
        setActive(true)
        candidate.addEventListener('release', () => {
          if (lock !== candidate) return
          lock = undefined
          if (!disposed) setActive(false)
        }, { once: true })
      } catch { if (!disposed) setActive(false) }
      finally { requesting = false }
    }
    const visibility = () => {
      if (document.visibilityState === 'visible') void acquire()
      else { const current = lock; lock = undefined; setActive(false); void current?.release().catch(() => {}) }
    }
    void acquire()
    document.addEventListener('visibilitychange', visibility)
    document.addEventListener('pointerdown', acquire, { passive: true })
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', visibility)
      document.removeEventListener('pointerdown', acquire)
      void lock?.release().catch(() => {})
    }
  }, [enabled, supported])
  return { supported, active }
}
