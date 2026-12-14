import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { readMemory, recordVisit, writeMemory } from '../lib/reading-memory'
import { engravedMeasureId, scoreElementIndex } from '../lib/score-elements'
import { measureClickTarget } from '../lib/score-measure-click'
import { rememberScorePosition } from '../lib/score-reading-dom'

export function useReadingMemory(id: string | undefined, paperRef: RefObject<HTMLDivElement | null>) {
  const memory = useMemo(() => readMemory(id), [id])
  const resumeId = useRef<string | undefined>(undefined)
  const restored = useRef(false)
  const restore = useCallback(() => {
    const paper = paperRef.current
    if (!id || !paper || restored.current) return
    const { measureFragments } = scoreElementIndex(paper)
    if (!measureFragments.size) return
    restored.current = true
    recordVisit(id)
    const target = memory.measure && measureFragments.get(memory.measure)?.[0]
    if (!target) return
    resumeId.current = measureClickTarget(paper, target)?.playbackId
    rememberScorePosition(paper, target)
    const top = target.getBoundingClientRect().top
    if (top > window.innerHeight * .65 || top < 0)
      window.scrollTo({ top: window.scrollY + top - window.innerHeight * .24, behavior: 'instant' })
  }, [id, memory, paperRef])

  useLayoutEffect(() => {
    const paper = paperRef.current
    if (!id || !paper) return
    restored.current = false
    resumeId.current = undefined
    let timer: number | undefined
    const save = (measure?: Element | null) => {
      if (!restored.current) return
      if (measure) memory.measure = engravedMeasureId(measure)
      writeMemory(id, memory)
    }
    const capture = () => {
      timer = undefined
      if (!restored.current || !paper.isConnected) return
      const top = document.querySelector('.reader-top-nav')?.getBoundingClientRect().bottom ?? 0
      const measures = paper.querySelectorAll('g.measure')
      for (const measure of measures) {
        const rect = measure.getBoundingClientRect()
        if (rect.bottom > top + 8 && rect.top < window.innerHeight) {
          if (window.scrollY <= 1) { memory.measure = undefined; save() }
          else save(measure)
          break
        }
      }
    }
    const scroll = () => {
      if (!restored.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(capture, 160)
    }
    const focus = (event: Event) => {
      const measure = event.target instanceof Element && event.target.closest('g.measure')
      if (!measure) return
      window.clearTimeout(timer)
      timer = undefined
      save(measure)
    }
    const flush = () => {
      window.clearTimeout(timer)
      if (timer !== undefined) capture()
      const playing = paper.querySelector('.is-playing-measure')
      if (playing && playing.getBoundingClientRect().bottom > 0 && playing.getBoundingClientRect().top < innerHeight) save(playing)
    }
    paper.addEventListener('click', focus)
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('pagehide', flush)
    return () => {
      flush()
      paper.removeEventListener('click', focus)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', flush)
    }
  }, [id, memory, paperRef])
  return { memory, restore, resumeId }
}
