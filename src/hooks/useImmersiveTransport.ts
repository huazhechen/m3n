import { useEffect, useRef, useState } from 'react'

export function useImmersiveTransport(immersive: boolean, reveal: number, settingsOpen: boolean) {
  const [visible, setVisible] = useState(false)
  const [held, setHeld] = useState(false)
  const [activity, setActivity] = useState(0)
  useEffect(() => { setVisible(false); setHeld(false) }, [immersive])
  const previousReveal = useRef(reveal)
  useEffect(() => {
    if (previousReveal.current !== reveal) setVisible(immersive)
    previousReveal.current = reveal
  }, [immersive, reveal])
  useEffect(() => {
    if (!held) return
    const release = () => { setHeld(false); setActivity(value => value + 1) }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => { window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release) }
  }, [held])
  useEffect(() => {
    if (!immersive || !visible || held || settingsOpen) return
    const timer = window.setTimeout(() => setVisible(false), 3500)
    return () => window.clearTimeout(timer)
  }, [immersive, visible, held, settingsOpen, activity, reveal])
  return {
    visible,
    touch: () => { if (!immersive) return; setVisible(true); setActivity(value => value + 1) },
    hold: () => { if (immersive) setHeld(true) },
    release: () => { if (!immersive) return; setHeld(false); setActivity(value => value + 1) },
  }
}
