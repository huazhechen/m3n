import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { analyzeM3N, formatScoreDiagnostic } from '@m3n/notation'
import { hasScopedScoreFont } from '@m3n/numbered-notation/fonts'
import { isLocalScoreId } from '../lib/local-scores'
import { ScoreRenderer } from '../components/ScoreRenderer'
import { downloadScorePng } from '../lib/score-png'
import { LibraryHomeLink, NavActionContent, NavActionIcon, TopNav, WorksIndexLink } from '../components/TopNav'
import { presetScores } from '../lib/samples'
import { sortScoresByCategory } from '@m3n/score-core/library'
import { useScoreSource } from '../hooks/useScoreSource'
import { prepareScoreRendering, type ScoreDisplaySettings } from '../lib/render-score'
import { readNotationMode, readRenderMode } from '../lib/renderer-settings'
import { ScoreLoadStatus } from '../components/ScoreLoadStatus'
import { attachScoreSwipe } from '../lib/score-swipe'
import { ScoreControlIcon } from '../components/ScoreControlIcon'
import { ScoreNavigation } from '../components/ScoreNavigation'
import { attachScoreKeyboard } from '../lib/score-reader-keyboard'

export function ScoreReaderPage({ collection = 'scores' }: { collection?: 'scores' | 'works' }) {
  const { slug } = useParams()
  useEffect(() => {
    // Covers client-side navigation; the initial URL also starts this at bootstrap.
    void prepareScoreRendering(readNotationMode()).catch(() => {})
  }, [])
  const navigate = useNavigate()
  const [immersive, setImmersive] = useState(false)
  const readerRef = useRef<HTMLElement>(null)
  const [works, setWorks] = useState<typeof presetScores>([])
  const basePath = collection === 'works' ? '/works' : ''
  const navProps = collection === 'works' ? { libraryTo: basePath, libraryLabel: '独立作品' } : {}
  const orderedScores = useMemo(() => collection === 'works' ? works : sortScoresByCategory(presetScores), [collection, works])
  const score = orderedScores.find((item) => item.slug === slug)
  const { source: scoreSource, status, error, retry, progress } = useScoreSource(slug, collection)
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
    setImmersive(value => !value)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const targetTop = paged && paper
        ? paper.getBoundingClientRect().top + window.scrollY
        : top
      if (anchor && targetTop !== undefined) window.scrollBy({ top: anchor.getBoundingClientRect().top - targetTop, behavior: 'instant' })
    }))
  }

  if (status === 'missing' && collection === 'scores') return <Navigate to="/" replace />
  if (status !== 'ready') return <main className="score-reader-page"><TopNav /><ScoreLoadStatus {...navProps} status={status} progress={progress} error={error} onRetry={retry} /></main>

  const fontScope = collection === 'works' ? 'works' : 'library'
  const systemCjk = isLocalScoreId(slug) || !hasScopedScoreFont(analysis.score, fontScope)
  return (
    <main className="score-reader-page" ref={readerRef} data-reader-immersive={immersive || undefined}>
      <ScoreNavigation immersive={immersive} menuActions={closeMenu => <>
        <button type="button" aria-label="导出 PNG" aria-busy={exporting} disabled={exporting} onClick={() => { closeMenu(); void exportPng() }}><NavActionIcon action={exporting ? 'loading' : 'print'} /><span>{exporting ? '导出中…' : '导出 PNG'}</span></button>

        <Link aria-label="编辑" to={collection === 'works' ? `/works/${slug}/edit` : `/editor/${slug}`}><NavActionContent action="edit" /></Link>
        {collection === 'works' && <WorksIndexLink />}
        <LibraryHomeLink />
      </>}>{readingControls => <section className="score-reader" aria-label={`${result.title || score?.title || 'Shared'} 乐谱`}>
        <div className="reader-corner-controls"><button type="button" className="reader-immersion-toggle" aria-label={immersive ? '退出沉浸浏览' : '沉浸浏览'} title={immersive ? '退出沉浸浏览' : '沉浸浏览'} aria-pressed={immersive} onClick={toggleImmersive}><ScoreControlIcon name={immersive ? 'exitImmersion' : 'immersion'} /></button></div>
        <ScoreRenderer
          key={`${collection}:${slug}`}
          fontScope={fontScope}
          systemCjk={systemCjk}
          immersive={immersive}
          {...readingControls}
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
      </section>}</ScoreNavigation>
    </main>
  )
}
