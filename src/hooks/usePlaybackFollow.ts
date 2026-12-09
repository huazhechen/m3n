import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { followPlayingMeasure, playbackPositionIsOffscreen, playbackRowIsOffscreen } from '../lib/score-playback-follow'

/** Scroll only when playback leaves a visible row for an offscreen row. */
export function usePlaybackFollow(paperRef: RefObject<HTMLDivElement | null>, playing: boolean, scoreId?: string) {
  const previousRowRef = useRef<Element | null>(null)
  const [outOfView, setOutOfView] = useState(false)
  const updateVisibility = useCallback(() => {
    setOutOfView(!!paperRef.current && playbackPositionIsOffscreen(paperRef.current))
  }, [paperRef])
  useEffect(() => { previousRowRef.current = null; setOutOfView(false) }, [scoreId])
  useEffect(() => {
    if (!playing) return
    document.addEventListener('scroll', updateVisibility, { passive: true, capture: true })
    window.addEventListener('scroll', updateVisibility, { passive: true })
    window.addEventListener('resize', updateVisibility)
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(updateVisibility) : undefined
    if (paperRef.current) resize?.observe(paperRef.current)
    updateVisibility()
    return () => {
      resize?.disconnect()
      document.removeEventListener('scroll', updateVisibility, true)
      window.removeEventListener('scroll', updateVisibility)
      window.removeEventListener('resize', updateVisibility)
    }
  }, [playing, updateVisibility])
  const advancePlayback = (measure: SVGGElement | undefined, running: boolean) => {
    const row = measure?.closest('g.system') ?? measure ?? null
    const previous = previousRowRef.current
    previousRowRef.current = row
    if (running && measure && row && row !== previous && previous?.isConnected
      && !playbackRowIsOffscreen(previous) && playbackRowIsOffscreen(row)) {
      followPlayingMeasure(measure)
    }
    if (row !== previous || !running) updateVisibility()
  }
  const resumeFollow = () => {
    const measure = paperRef.current?.querySelector<SVGGElement>('g.is-playing-measure')
    if (measure) {
      followPlayingMeasure(measure)
      previousRowRef.current = measure.closest('g.system') ?? measure
    }
    updateVisibility()
  }
  return { showResumeFollow: playing && outOfView, advancePlayback, updateVisibility, resumeFollow }
}
