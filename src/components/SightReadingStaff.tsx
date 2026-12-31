import { scaleDegreeColorVariables } from '../lib/scale-degree-colors'
import type { NoteDetail } from '../lib/sight-reading-history'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { PerformanceNote } from '@m3n/notation'
import { CONTINUOUS_READER_DISPLAY_MAXIMUM } from '../lib/renderer-settings'
import { engraveSightReading, mountSightReadingSheet, mountSightReadingStream, reviewSightReadingNote, SIGHT_READING_STREAM_SIZE, type SightReadingSheet } from '../lib/sight-reading-sheet'
import type { SightReadingProgress, SightReadingRound } from '../lib/sight-reading'

export function SightReadingStaff({ degreeColors, round, next, reviewNoteIndex, progress, timed, onReady, onNotes, onDiscard }: {
  degreeColors: boolean
  round: SightReadingRound
  next?: () => SightReadingRound
  reviewNoteIndex?: number
  progress: SightReadingProgress
  timed: boolean
  onReady: (sheet: SightReadingSheet) => void
  onNotes: (notes: readonly PerformanceNote[], answers: SightReadingRound['answers'], details: NoteDetail[], ends: number[]) => void
  onDiscard: (index: number) => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const mounted = useRef<SightReadingSheet>(undefined)
  const stream = useRef<ReturnType<typeof mountSightReadingStream>>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<string>()
  const [rendered, setRendered] = useState(false)
  const [groups, setGroups] = useState<SVGGElement[][]>([])
  useEffect(() => {
    if (!next) return
    const slot = viewport.current!
    const card = paper.current!.parentElement!
    const { width, height } = SIGHT_READING_STREAM_SIZE
    const update = () => {
      const fittedWidth = Math.max(0, Math.min(slot.clientWidth - 2,
        (slot.clientHeight - 2) * width / height, CONTINUOUS_READER_DISPLAY_MAXIMUM - 2))
      card.style.width = `${fittedWidth + 2}px`
      card.style.height = `${fittedWidth * height / width + 2}px`
    }
    update()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : undefined
    observer?.observe(slot)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [next])
  useEffect(() => {
    const host = paper.current!
    let active = true
    void engraveSightReading(round, timed, Boolean(next)).then(rendering => {
      if (!active) return
      if (next) {
        stream.current = mountSightReadingStream(host, rendering, timed, next, onNotes, onDiscard, setFailed)
        mounted.current = stream.current
      } else {
        mounted.current = mountSightReadingSheet(host, rendering, timed)
        setGroups(rendering.groups)
        const systems = [...rendering.svg.querySelectorAll('g.system')]
        const ends = systems.map((_, index) => index === systems.length - 1 ? rendering.groups.length
          : rendering.groups.findIndex(group => systems[index + 1]!.contains(group[0]!)))
        onNotes(rendering.notes, round.answers, rendering.details, ends)
      }
      setRendered(true)
      onReady(mounted.current)
    }).catch(error => { if (active) setFailed(String(error)) })
    return () => {
      active = false
      stream.current?.dispose()
      stream.current = undefined
      mounted.current = undefined
    }
  }, [attempt, next, onDiscard, onNotes, onReady, round, timed])

  useEffect(() => { mounted.current?.update(progress) }, [progress, rendered])
  useEffect(() => {
    if (reviewNoteIndex !== undefined) {
      mounted.current?.review?.(reviewNoteIndex)
      return reviewSightReadingNote(groups, reviewNoteIndex)
    }
  }, [groups, reviewNoteIndex])

  return <div ref={viewport} className="sight-reading-paper-viewport"><div className="sight-reading-paper" style={{ maxWidth: CONTINUOUS_READER_DISPLAY_MAXIMUM }}>
    <div ref={paper} className="sight-reading-score" data-degree-colors={degreeColors || undefined}
      style={degreeColors ? scaleDegreeColorVariables() as CSSProperties : undefined} role="img" aria-label={round.selection ? '乐曲练习谱' : next ? '无限练习谱' : '八小节练习谱'} />
    {failed
      ? <div className={rendered ? 'sight-reading-paper-status sight-reading-stream-error' : 'sight-reading-paper-status'}>
        <span role="alert">{rendered ? '后续谱面加载失败。' : '谱面加载失败。'}<br />{failed}</span>
        <button type="button" onClick={() => {
          if (stream.current) stream.current.retry()
          else { setFailed(undefined); setAttempt(current => current + 1) }
        }}>重试</button></div>
      : !rendered && <p className="sight-reading-paper-status" role="status">正在绘制谱面…</p>}
  </div></div>
}
