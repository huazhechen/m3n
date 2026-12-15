import { scoreElementIndex } from '../lib/score-elements'
import { describeAccessibleScore } from '../lib/score-accessibility'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
import { renderScoreInto, type RenderPhase, type ScoreDisplaySettings } from '../lib/render-score'
import { usePagedReaderLayout } from './usePagedReaderLayout'
import { attachScoreZoom } from '../lib/score-zoom'
import { addMeasureHighlight, addInvalidMeasureHighlights } from '../lib/score-measure-highlight'
import { continuousReaderLayout, DEFAULT_SCORE_WIDTH, SCORE_WIDTH_MIN, clampScoreWidth, readCompactLayout, readRenderMode, readNotationMode, type NotationMode, type RenderMode, readRendererSetting } from '../lib/renderer-settings'

type ScoreLayoutOptions = {
  paperRef: RefObject<HTMLDivElement | null>
  scoreDocument: ScoreDocument
  semantics?: ScoreSemantics
  showLyrics: boolean
  scoreId?: string
  compact: boolean
  playbackOnly: boolean
  notationMode?: NotationMode
  previewWidth?: number
  autoSearchWidth: boolean
  editorMode?: boolean
  fitPagedToViewport: boolean
  immersive: boolean
  playbackTranspose: number
  invalidMeasureIds: string[]
  activeXmlId?: string | null
  onNoteClick?: (xmlId: string) => void
  onLayoutWidthChange?: (width: number) => void
  onDisplaySettingsChange?: (settings: ScoreDisplaySettings) => void
  restoreAfterLayoutRef: RefObject<() => void>
  setMessage: (message: string) => void
}

/** Own one displayed score and discard stale async render results. */
export function useScoreLayout({ paperRef, scoreDocument, semantics, showLyrics, scoreId, compact, playbackOnly, notationMode: suppliedNotationMode, previewWidth, autoSearchWidth, editorMode = false, fitPagedToViewport, immersive, playbackTranspose, invalidMeasureIds, activeXmlId, onNoteClick, onLayoutWidthChange, onDisplaySettingsChange, restoreAfterLayoutRef, setMessage }: ScoreLayoutOptions) {
  const zoomRef = useRef<ReturnType<typeof attachScoreZoom> | null>(null)
  const [zoomed, setZoomed] = useState(false)
  useEffect(() => {
    const paper = paperRef.current
    setZoomed(false)
    if (!paper) return
    const zoom = attachScoreZoom(paper, scale => setZoomed(scale !== 1))
    zoomRef.current = zoom
    return () => {
      zoom.destroy()
      zoomRef.current = null
    }
  }, [scoreId])
  const invalidMeasureIdsRef = useRef(invalidMeasureIds)
  useLayoutEffect(() => {
    invalidMeasureIdsRef.current = invalidMeasureIds
    if (paperRef.current) addInvalidMeasureHighlights(paperRef.current, invalidMeasureIds)
  }, [paperRef, invalidMeasureIds])
  const hasRenderedRef = useRef(false)
  const manualWidthRef = useRef(false)
  const autoWidthSelectionRef = useRef<{ scoreDocument: ScoreDocument; settings: string; width: number } | null>(null)
  const [storedNotationMode, setNotationMode] = useState<NotationMode>(() => playbackOnly ? 'movable' : readNotationMode())
  const notationMode = suppliedNotationMode ?? storedNotationMode
  const accessibleText = useMemo(() => {
    try {
      return describeAccessibleScore(scoreDocument, { semantics, notationMode, transpose: playbackTranspose, forDisplay: true })
    } catch {
      return { title: `${scoreDocument.title || '乐谱'}，无障碍读谱`, summary: '当前乐谱尚无法生成读屏文本，请检查乐谱内容。', measures: [] }
    }
  }, [scoreDocument, semantics, notationMode, playbackTranspose])
  const defaultWidth = DEFAULT_SCORE_WIDTH
  const [layoutWidth, setLayoutWidth] = useState(defaultWidth)
  const [storedRenderMode, setRenderMode] = useState<RenderMode>(() => compact || editorMode ? 'continuous' : readRenderMode())
  const renderMode = editorMode ? 'continuous' : storedRenderMode
  const [storedCompactLayout, setCompactLayout] = useState(readCompactLayout)
  const compactLayout = fitPagedToViewport && !compact && !editorMode ? storedCompactLayout : undefined
  usePagedReaderLayout(paperRef, fitPagedToViewport && renderMode === 'paged', immersive)
  useEffect(() => {
    if (fitPagedToViewport) zoomRef.current?.reset()
  }, [immersive, fitPagedToViewport, renderMode])
  const [fitWidth, setFitWidth] = useState(compact && !playbackOnly)
  const [measureNumbers, setMeasureNumbers] = useState(() => !playbackOnly && readRendererSetting('m3n:measure-numbers', 0, 0, 1) === 1)
  const [usePreviousLayout, setUsePreviousLayout] = useState(false)
  const linearStaffComfort = notationMode === 'staff' && compactLayout !== undefined ? usePreviousLayout : undefined
  const autoWidthSettings = JSON.stringify([notationMode, playbackTranspose, compactLayout, linearStaffComfort])
  const [contentWidth, setContentWidth] = useState(0)
  const [hasAudioControls, setHasAudioControls] = useState(false)
  const [isRendering, setIsRendering] = useState(false)
  const [renderPhase, setRenderPhase] = useState<RenderPhase | null>(null)
  const [selectedXmlId, setSelectedXmlId] = useState<string | null>(null)
  const automaticWidth = autoSearchWidth && !manualWidthRef.current && renderMode === 'paged' && !compact && !previewWidth
  const continuousReader = fitPagedToViewport && renderMode === 'continuous' && !compact && !previewWidth
  const renderWidth = editorMode ? DEFAULT_SCORE_WIDTH : previewWidth ?? (continuousReader ? continuousReaderLayout(compactLayout ?? false).width : fitWidth ? Math.max(SCORE_WIDTH_MIN, contentWidth || layoutWidth) : layoutWidth)
  // Updating the displayed automatic width must not start another layout.
  const requestedWidth = automaticWidth ? undefined : renderWidth
  useLayoutEffect(() => {
    // A different notation needs its own width search. Remove the previous
    // drawing before paint, including while resources and width are pending.
    paperRef.current?.replaceChildren()
    if (paperRef.current) delete paperRef.current.dataset.selectedWidth
  }, [notationMode])
  useEffect(() => {
    setLayoutWidth(defaultWidth)
    autoWidthSelectionRef.current = null
    manualWidthRef.current = false
  }, [scoreId, defaultWidth])
  useEffect(() => {
    setFitWidth(compact && !playbackOnly)
  }, [scoreId, compact, playbackOnly])
  useEffect(() => {
    onDisplaySettingsChange?.({ width: renderWidth, paged: renderMode === 'paged', compactLayout, linearStaffComfort, notationMode, measureNumbers, showLyrics, transpose: playbackTranspose })
  }, [renderWidth, renderMode, compactLayout, linearStaffComfort, notationMode, measureNumbers, showLyrics, playbackTranspose, onDisplaySettingsChange])
  useEffect(() => { setSelectedXmlId(null) }, [scoreDocument])
  useEffect(() => {
    const paper = paperRef.current
    if (!paper) return
    const updateWidth = () => {
      const width = Math.floor(paper.clientWidth)
      setContentWidth((current) => current === width ? current : width)
    }
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(paper)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const paper = paperRef.current
    if (!paper || requestedWidth === 0) return
    const controller = new AbortController()
    const isInitialRender = !hasRenderedRef.current
    if (isInitialRender) paper.innerHTML = ''
    setMessage('')
    setIsRendering(true)
    setRenderPhase(isInitialRender ? 'loading-library' : null)
    void (async () => {
      try {
        const selectedWidth = autoWidthSelectionRef.current
        const autoWidth = autoSearchWidth && !manualWidthRef.current && renderMode === 'paged' && !compact && !previewWidth && (selectedWidth?.scoreDocument !== scoreDocument || selectedWidth.settings !== autoWidthSettings)
        const { message, width } = await renderScoreInto(paper, {
          scoreDocument, semantics, accessibleText, width: autoWidth ? undefined : requestedWidth ?? selectedWidth?.width, autoWidth, paged: renderMode === 'paged', notationMode, measureNumbers: true, transpose: playbackTranspose,
          compactLayout, linearStaffComfort, sheetClass: 'score-page-sheet', signal: controller.signal,
          onPhase: phase => { if (!controller.signal.aborted) setRenderPhase(phase) },
        })
        if (controller.signal.aborted) return
        if (autoWidth) {
          if (width !== undefined) setLayoutWidth(current => current === width ? current : width)
          if (width !== undefined) autoWidthSelectionRef.current = { scoreDocument, settings: autoWidthSettings, width }
        }
        addInvalidMeasureHighlights(paper, invalidMeasureIdsRef.current)
        restoreAfterLayoutRef.current()
        setMessage(message)
        hasRenderedRef.current = true
        setHasAudioControls(true)
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : '乐谱渲染失败。')
          if (notationMode === 'staff') setHasAudioControls(true)
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsRendering(false)
          setRenderPhase(null)
        }
      }
    })()

    return () => controller.abort()
  }, [autoSearchWidth, autoWidthSettings, compact, compactLayout, linearStaffComfort, previewWidth, renderMode, requestedWidth, scoreDocument, semantics, accessibleText, notationMode, playbackTranspose])

  const cursorRef = useRef<{ element?: Element; measure?: SVGGElement }>({})
  useEffect(() => {
    const paper = paperRef.current
    const xmlId = onNoteClick ? activeXmlId ?? selectedXmlId : null
    const index = xmlId && paper ? scoreElementIndex(paper) : undefined
    const element = xmlId ? index?.cursorElement(xmlId) : undefined
    const measure = element ? index?.measures.get(element) ?? undefined : undefined
    const previous = cursorRef.current
    if (previous.element !== element) {
      previous.element?.classList.remove('is-cursor-active')
      element?.classList.add('is-cursor-active')
    }
    if (previous.measure !== measure) {
      previous.measure?.classList.remove('is-cursor-active-measure')
      if (measure) {
        addMeasureHighlight(measure, 'measure-cursor-highlight')
        measure.classList.add('is-cursor-active-measure')
      }
    }
    cursorRef.current = { element, measure }
  }, [paperRef, activeXmlId, isRendering, selectedXmlId, onNoteClick])

  const changeLayoutWidth = (value: number) => {
    const width = clampScoreWidth(value, false)
    manualWidthRef.current = true
    // Cancel pending automatic refinement when the reader chooses a width.
    setFitWidth(false)
    setLayoutWidth(width)
    onLayoutWidthChange?.(width)
  }

  const resetWidth = () => {
    manualWidthRef.current = false
    const selected = autoWidthSelectionRef.current
    const width = autoSearchWidth && selected?.scoreDocument === scoreDocument && selected.settings === autoWidthSettings ? selected.width : defaultWidth
    setFitWidth(false)
    setLayoutWidth(width)
    onLayoutWidthChange?.(width)
  }
  return { accessibleText, zoomed, resetZoom: () => zoomRef.current?.reset(), notationMode, setNotationMode, renderMode, setRenderMode, measureNumbers, setMeasureNumbers,
    compactLayout, setCompactLayout, linearStaffComfort, setUsePreviousLayout,
    fitWidth, renderWidth, isRendering, renderPhase, hasAudioControls, setSelectedXmlId, changeLayoutWidth, resetWidth }
}
