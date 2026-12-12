import { useEffect, useRef, useState } from 'react'
import type { PerformanceNote } from '@m3n/notation'
import { CONTINUOUS_READER_DISPLAY_MAXIMUM } from '../lib/renderer-settings'
import { engraveSightReading, mountSightReadingSheet, mountSightReadingStream, reviewSightReadingNote, type SightReadingSheet } from '../lib/sight-reading-sheet'
import type { SightReadingProgress, SightReadingRound } from '../lib/sight-reading'

export function SightReadingStaff({ round, next, reviewNoteIndex, progress, timed, onReady, onNotes, onDiscard }: {
  round: SightReadingRound
  next?: () => SightReadingRound
  reviewNoteIndex?: number
  progress: SightReadingProgress
  timed: boolean
  onReady: (sheet: SightReadingSheet) => void
  onNotes: (notes: readonly PerformanceNote[], answers: SightReadingRound['answers']) => void
  onDiscard: (index: number) => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  const mounted = useRef<SightReadingSheet>(undefined)
  const stream = useRef<ReturnType<typeof mountSightReadingStream>>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<string>()
  const [rendered, setRendered] = useState(false)
  const [groups, setGroups] = useState<SVGGElement[][]>([])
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
        onNotes(rendering.notes, round.answers)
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
    if (reviewNoteIndex !== undefined) return reviewSightReadingNote(groups, reviewNoteIndex)
  }, [groups, reviewNoteIndex])

  return <div className="sight-reading-paper" style={{ maxWidth: CONTINUOUS_READER_DISPLAY_MAXIMUM }}>
    <div ref={paper} className="sight-reading-score" role="img" aria-label={next ? '无限练习谱' : '八小节练习谱'} />
    {failed
      ? <div className={rendered ? 'sight-reading-paper-status sight-reading-stream-error' : 'sight-reading-paper-status'}>
        <span role="alert">{rendered ? '后续谱面加载失败。' : '谱面加载失败。'}<br />{failed}</span>
        <button type="button" onClick={() => {
          if (stream.current) stream.current.retry()
          else { setFailed(undefined); setAttempt(current => current + 1) }
        }}>重试</button></div>
      : !rendered && <p className="sight-reading-paper-status" role="status">正在绘制谱面…</p>}
  </div>
}
