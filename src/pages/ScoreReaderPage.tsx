import { Link, useNavigate, useParams } from 'react-router-dom'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { analyzeM3N, formatScoreDiagnostic } from '@m3n/notation'
import { ScoreRenderer } from '../components/ScoreRenderer'
import { downloadScorePng } from '../lib/score-png'
import { NavActionContent, NavActionIcon, PracticeToolLinks, TopNav } from '../components/TopNav'
import { presetScores } from '../lib/samples'
import { sortScoresByCategory } from '@m3n/score-core/library'
import { useScoreSource } from '../hooks/useScoreSource'
import { prepareScoreRendering, type ScoreDisplaySettings } from '../lib/render-score'
import { readNotationMode, readRenderMode, readRendererSetting, writeRendererSetting } from '../lib/renderer-settings'
import { ScoreLoadStatus } from '../components/ScoreLoadStatus'
import { attachScoreSwipe } from '../lib/score-swipe'
import { usePracticeMetronome } from '../hooks/usePracticeMetronome'
import { ScoreControlIcon } from '../components/ScoreControlIcon'
import { MetronomePanel } from '../components/MetronomePanel'
import { useScreenWakeLock } from '../hooks/useScreenWakeLock'
import { attachScoreKeyboard } from '../lib/score-reader-keyboard'

export function ScoreReaderPage({ collection = 'scores' }: { collection?: 'scores' | 'works' }) {
  const { slug } = useParams()
  useEffect(() => {
    // Covers client-side navigation; the initial URL also starts this at bootstrap.
    void prepareScoreRendering(readNotationMode()).catch(() => {})
  }, [])
  const navigate = useNavigate()
  const metronomeRef = useRef<HTMLDivElement>(null)
  const metronomeId = useId()
  const [metronomeOpen, setMetronomeOpen] = useState(false)
  const [readingControlsTarget, setReadingControlsTarget] = useState<HTMLDivElement | null>(null)
  const [readingMenuTarget, setReadingMenuTarget] = useState<HTMLDivElement | null>(null)
  const toolsId = useId()
  const toolsRef = useRef<HTMLDivElement>(null)
  const [toolsOpen, setToolsOpen] = useState(false)
  const practice = usePracticeMetronome()
  const [immersive, setImmersive] = useState(false)
  const readerRef = useRef<HTMLElement>(null)
  const [works, setWorks] = useState<typeof presetScores>([])
  const basePath = collection === 'works' ? '/works' : '/scores'
  const navProps = collection === 'works' ? { libraryTo: basePath, libraryLabel: '独立作品' } : {}
  const orderedScores = useMemo(() => collection === 'works' ? works : sortScoresByCategory(presetScores), [collection, works])
  const score = orderedScores.find((item) => item.slug === slug)
  const { source: scoreSource, status, error, retry, progress } = useScoreSource(slug, collection)
  const [keepAwake, setKeepAwake] = useState(() => readRendererSetting('m3n:keep-awake', 1, 0, 1) === 1)
  const wakeLock = useScreenWakeLock(keepAwake && status === 'ready')
  useEffect(() => {
    if (collection !== 'works') return
    let cancelled = false
    void import('../lib/works').then(module => module.getWorks()).then(value => {
      if (!cancelled) setWorks(value)
    }).catch(() => { /* Source loading owns the retry UI. */ })
    return () => { cancelled = true }
  }, [collection, slug, status])
  const exportRequestRef = useRef<AbortController | null>(null)
  const [exporting, setExporting] = useState(false)
  const [displaySettings, setDisplaySettings] = useState<ScoreDisplaySettings | null>(null)
  const [exportError, setExportError] = useState('')
  const analysis = useMemo(() => analyzeM3N(scoreSource ?? ''), [scoreSource])
  useEffect(() => {
    setExporting(false)
    setExportError('')
    return () => exportRequestRef.current?.abort()
  }, [analysis.score])
  const exportPng = async () => {
    if (exporting) return
    const controller = new AbortController()
    exportRequestRef.current = controller
    setExporting(true); setExportError('')
    try {
      await downloadScorePng(analysis.score, analysis.score.title, `https://score.cheesefans.com${basePath}/${encodeURIComponent(slug ?? '')}`,
        displaySettings ?? { width: 720, paged: readRenderMode() === 'paged' }, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) setExportError(error instanceof Error ? error.message : 'PNG 导出失败，请重试。')
    } finally {
      if (!controller.signal.aborted) setExporting(false)
      if (exportRequestRef.current === controller) exportRequestRef.current = null
    }
  }
  const { invalidMeasureIds: invalidMeasures } = analysis
  const result = { ...analysis.score, ...analysis.interaction, diagnostics: analysis.diagnostics }

  const scoreIndex = score ? orderedScores.indexOf(score) : -1
  const previousScore = scoreIndex > 0 ? orderedScores[scoreIndex - 1] : undefined
  const nextScore = scoreIndex >= 0 ? orderedScores[scoreIndex + 1] : undefined
  useEffect(() => {
    if (status !== 'ready' || !readerRef.current) return
    const changeScore = (direction: 'previous' | 'next') => {
      const destination = direction === 'previous' ? previousScore : nextScore
      if (destination) void navigate(`${basePath}/${destination.slug}`)
    }
    const stopSwipe = attachScoreSwipe(readerRef.current, changeScore)
    const stopKeyboard = attachScoreKeyboard(readerRef.current, changeScore)
    return () => { stopSwipe(); stopKeyboard() }
  }, [status, basePath, previousScore, nextScore, navigate])

  const toggleImmersive = () => {
    const paper = readerRef.current?.querySelector('.score-paper')
    const paged = paper?.getAttribute('data-render-mode') === 'paged'
    const selector = paged ? '.score-page-sheet' : 'g.measure'
    const anchor = [...paper?.querySelectorAll(selector) ?? []].find(element => element.getBoundingClientRect().bottom > 100)
    const top = anchor?.getBoundingClientRect().top
    toolsRef.current?.hidePopover()
    metronomeRef.current?.hidePopover()
    setImmersive(value => !value)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const targetTop = paged && paper
        ? paper.getBoundingClientRect().top + window.scrollY
        : top
      if (anchor && targetTop !== undefined) window.scrollBy({ top: anchor.getBoundingClientRect().top - targetTop, behavior: 'instant' })
    }))
  }

  const wakeLockControl = <button type="button" role="switch" aria-label="屏幕常亮" aria-checked={keepAwake && wakeLock.supported}
          title={!wakeLock.supported ? '当前浏览器不支持屏幕常亮' : keepAwake ? wakeLock.active ? '保持屏幕常亮' : '等待系统允许屏幕常亮' : '开启屏幕常亮'}
          disabled={!wakeLock.supported} onClick={() => { const value = !keepAwake; setKeepAwake(value); writeRendererSetting('m3n:keep-awake', value ? 1 : 0) }}>
          <ScoreControlIcon name="sun" /><span>{wakeLock.supported ? '常亮' : '常亮（不支持）'}</span>
        </button>

  if (status !== 'ready') return <main><TopNav {...navProps} /><ScoreLoadStatus {...navProps} status={status} progress={progress} error={error} onRetry={retry} /></main>

  return (
    <main className="score-reader-page" ref={readerRef} data-reader-immersive={immersive || undefined}>
      <TopNav {...navProps} readerTitle={result.title || score?.title || '乐谱'} actions={<div className="score-reader-actions">
        <div ref={setReadingControlsTarget} className="reader-reading-controls" />
        <button type="button" className="action-button reader-metronome-button" aria-label="节拍器" aria-haspopup="dialog" aria-expanded={metronomeOpen} aria-controls={metronomeId} popoverTarget={metronomeId} title="节拍器"><NavActionContent action="metronome" /></button>

        <button type="button" className="action-button" aria-label="工具" aria-haspopup="dialog" aria-expanded={toolsOpen} aria-controls={toolsId} popoverTarget={toolsId} title="工具"><NavActionContent action="tools" /></button>
      </div>} />
      <div ref={toolsRef} id={toolsId} popover="auto" role="dialog" aria-label="乐谱工具" className="reader-more-popover" onToggle={event => setToolsOpen(event.newState === 'open')}>
        <PracticeToolLinks />
        <hr />
        <div ref={setReadingMenuTarget} className="reader-menu-settings" />
        <hr />
        <button type="button" aria-label="导出 PNG" aria-busy={exporting} disabled={exporting} onClick={() => { toolsRef.current?.hidePopover(); void exportPng() }}><NavActionIcon action={exporting ? 'loading' : 'print'} /><span>{exporting ? '导出中…' : '导出 PNG'}</span></button>

        <Link aria-label="编辑" to={collection === 'works' ? `/works/${slug}/edit` : `/editor/${slug}`}><NavActionContent action="edit" /></Link>
        <Link to={basePath} aria-label="回到谱集"><NavActionIcon action="library" /><span>回到谱集</span></Link>
        <Link to="/" aria-label="回到主页"><NavActionIcon action="home" /><span>回到主页</span></Link>
      </div>
      <div ref={metronomeRef} id={metronomeId} popover="auto" role="dialog" aria-label="节拍器设置" className="reader-metronome-popover" onToggle={event => setMetronomeOpen(event.newState === 'open')}>
        <MetronomePanel controller={practice} onStarted={() => metronomeRef.current?.hidePopover()} />
      </div>
      <section className="score-reader" aria-label={`${result.title || score?.title || 'Shared'} 乐谱`}>
        <div className="reader-corner-controls"><button type="button" className="reader-immersion-toggle" aria-label={immersive ? '退出沉浸浏览' : '沉浸浏览'} title={immersive ? '退出沉浸浏览' : '沉浸浏览'} aria-pressed={immersive} onClick={toggleImmersive}><ScoreControlIcon name={immersive ? 'exitImmersion' : 'immersion'} /></button></div>
        <ScoreRenderer
          key={`${collection}:${slug}`}
          fontScope={collection === 'works' ? 'works' : 'library'}
          immersive={immersive}
          readingControlsTarget={readingControlsTarget}
          readingMenuTarget={readingMenuTarget}
          wakeLockControl={wakeLockControl}
          fitPagedToViewport
          scoreId={collection === 'works' ? `works:${slug}` : slug}
          scoreDocument={analysis.score} semantics={analysis.semantics}

          sourceMap={result.sourceMap}
          invalidMeasureIds={invalidMeasures}
          onDisplaySettingsChange={setDisplaySettings}
        />
        {exportError && <p className="render-message" role="alert">{exportError}</p>}
        {result.diagnostics.length > 0 && (
          <ul className="diagnostics score-reader-diagnostics" aria-label="乐谱校验错误">
            {result.diagnostics.map((item) => <li key={`${item.code}:${item.message}`}>{formatScoreDiagnostic(item)}</li>)}
          </ul>
        )}
      </section>
    </main>
  )
}
