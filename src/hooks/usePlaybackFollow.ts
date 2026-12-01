import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { followPlayingMeasure, playbackPositionIsOffscreen } from '../lib/score-playback-follow'

/** User scroll intent detaches following; programmatic scrolling never does. */
export function usePlaybackFollow(paperRef: RefObject<HTMLDivElement | null>, playing: boolean, scoreId?: string) {
  const followingRef = useRef(true)
  const [detached, setDetached] = useState(false)
  const [outOfView, setOutOfView] = useState(false)
  const updateVisibility = useCallback(() => {
    setOutOfView(!followingRef.current && !!paperRef.current && playbackPositionIsOffscreen(paperRef.current))
  }, [paperRef])
  useEffect(() => { followingRef.current = true; setDetached(false); setOutOfView(false) }, [scoreId])
  useEffect(() => {
    if (!playing) return
    const paper = paperRef.current
    if (!paper) return
    const inReadingArea = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      return target && !target.closest('a, button, input, select, textarea, [role="slider"], [contenteditable], dialog, [popover], .audio-controls')
        && (paper.contains(target) || target.contains(paper))
    }
    const detach = () => { followingRef.current = false; setDetached(true); updateVisibility() }
    const wheel = (event: WheelEvent) => { if (!event.ctrlKey && (event.deltaX || event.deltaY) && inReadingArea(event)) detach() }
    const key = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey && inReadingArea(event)
        && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) detach()
    }
    let start: { x: number; y: number; id: number } | undefined
    const down = (event: PointerEvent) => {
      start = inReadingArea(event) ? { x: event.clientX, y: event.clientY, id: event.pointerId } : undefined
      // The document scrollbar is outside the score's own hit area.
      if (event.target === document.documentElement && event.clientX >= document.documentElement.clientWidth) detach()
    }
    const move = (event: PointerEvent) => {
      if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) { detach(); start = undefined }
    }
    const end = () => { start = undefined }
    let touchStart: { x: number; y: number } | undefined
    const touchDown = (event: TouchEvent) => {
      touchStart = event.touches.length === 1 && inReadingArea(event) ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : undefined
    }
    const touchMove = (event: TouchEvent) => {
      if (touchStart && event.touches.length === 1 && Math.hypot(event.touches[0].clientX - touchStart.x, event.touches[0].clientY - touchStart.y) > 8) { detach(); touchStart = undefined }
    }
    const touchEnd = () => { touchStart = undefined }
    document.addEventListener('scroll', updateVisibility, { passive: true, capture: true })
    window.addEventListener('scroll', updateVisibility, { passive: true })
    window.addEventListener('resize', updateVisibility)
    window.addEventListener('touchstart', touchDown, { passive: true })
    window.addEventListener('touchmove', touchMove, { passive: true })
    window.addEventListener('touchend', touchEnd)
    window.addEventListener('touchcancel', touchEnd)
    window.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', down, { passive: true })
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      document.removeEventListener('scroll', updateVisibility, true)
      window.removeEventListener('scroll', updateVisibility)
      window.removeEventListener('resize', updateVisibility)
      window.removeEventListener('touchstart', touchDown)
      window.removeEventListener('touchmove', touchMove)
      window.removeEventListener('touchend', touchEnd)
      window.removeEventListener('touchcancel', touchEnd)
      window.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [paperRef, playing, updateVisibility])
  const resumeFollow = () => {
    followingRef.current = true
    setDetached(false)
    setOutOfView(false)
    const measure = paperRef.current?.querySelector<SVGGElement>('g.is-playing-measure')
    if (measure) followPlayingMeasure(measure)
  }
  return { followingRef, detached, showResumeFollow: playing && detached && outOfView, updateVisibility, resumeFollow }
}
