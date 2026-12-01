import { ResourceLoadingDialog } from '../components/ResourceLoadingDialog'
import { Link } from 'react-router-dom'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { scoreMetadataFromSource, type ScoreDiagnosticSeverity } from '@m3n/notation'
import { NavActionIcon, TopNav } from '../components/TopNav'
import { deleteLocalScore, listLocalScores, type LocalScore } from '../lib/local-scores'
import { presetScores, preparePresetScores, type PresetScore } from '../lib/samples'
import { sortScoresByTitle, sortScoresByModifiedTime, scoreTitleInitial } from '../lib/score-order'
import { LibraryIndex } from '../components/LibraryIndex'
import { matchesScoreSearch } from '../lib/score-search'
import { favoriteFirst, readScoreFavorites, writeScoreFavorites } from '../lib/score-favorites'

const ScorebookExportDialog = lazy(() => import('../components/ScorebookExportDialog').then(module => ({ default: module.ScorebookExportDialog })))

type LibraryView = 'alphabetical' | 'category' | 'modified'
const nextLibraryView: Record<LibraryView, LibraryView> = { alphabetical: 'category', category: 'modified', modified: 'alphabetical' }
const viewTitle: Record<LibraryView, string> = { alphabetical: '切换为分类展示', category: '切换为最后修改时间', modified: '切换为字母顺序' }
const viewLabel: Record<LibraryView, string> = { alphabetical: '首字母', category: '音乐类型', modified: '编辑时间' }

type ScoreCardData = {
  modifiedAt: number
  key: string
  category?: PresetScore['category']
  isLocal: boolean
  title: string
  titleSortKey: string
  severity: ScoreDiagnosticSeverity
  keySignature: string
  timeSignature: string
  tempo: number
  hasLyrics: boolean
  hasBass: boolean
  singer?: string
  composer?: string
  origin?: string
  searchText: string
  to: string
  onDelete?: () => void
}

function ScoreCard({
  isLocal,
  title,
  severity,
  keySignature,
  timeSignature,
  tempo,
  hasLyrics,
  hasBass,
  singer,
  composer,
  origin,
  to,
  onDelete,
  favorite,
  onToggleFavorite,
}: ScoreCardData & { favorite: boolean; onToggleFavorite: () => void }) {
  const hasDiagnostics = severity !== 'none'
  const diagnosticLabel = severity === 'lyric' ? '仅包含歌词对位问题' : '包含乐谱语法或结构错误'
  const className = `score-card${isLocal ? ' is-local-card' : ''}${hasDiagnostics ? ` is-${severity}-score` : ''}`
  const content = (
    <>
      <div>
        <h3>{title}</h3>
        <div className="score-notation-tags" aria-label={`调号 ${keySignature}，拍号 ${timeSignature}，速度 ${tempo} BPM`}>
          <span className="score-tag">调 {keySignature}</span>
          <span className="score-tag">拍 {timeSignature}</span>
          <span className="score-tag">速 {tempo} BPM</span>
          {isLocal && <span className="score-tag score-card-marker">本地</span>}
          {hasLyrics && <span className="score-tag">词</span>}
          {hasBass && <span className="score-tag">低</span>}
        </div>
      </div>
      {(singer || composer || origin) && <div className="score-card-footer">
        <span className="score-composer">{singer || composer || origin}</span>
      </div>}
    </>
  )
  return (
    <div className={className}>
      <Link className="score-card-content" to={to}
        aria-label={hasDiagnostics ? `${title}，${diagnosticLabel}` : `${title}，查看乐谱`}>
        {content}
      </Link>
      <button type="button" className="score-card-favorite" aria-label={`收藏《${title}》`}
        aria-pressed={favorite} title={favorite ? '取消收藏' : '收藏'} onClick={onToggleFavorite}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill={favorite ? 'currentColor' : 'none'}
          stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="m12 3 2.78 5.63L21 9.54l-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.93 1.06-6.2L3 9.54l6.22-.91Z" />
        </svg>
      </button>
      {onDelete && <button type="button" className="score-card-delete" onClick={onDelete}>删除</button>}
    </div>
  )
}

function presetCardData(score: PresetScore): ScoreCardData {
  return {
    key: `preset:${score.slug}`,
    category: score.category,
    modifiedAt: score.modifiedAt,
    isLocal: false,
    title: score.title,
    titleSortKey: score.titleSortKey,
    severity: score.diagnosticSeverity,
    keySignature: score.keySignature,
    timeSignature: score.timeSignature,
    tempo: score.tempo,
    hasLyrics: score.hasLyrics,
    hasBass: score.hasBass,
    singer: score.singer,
    composer: score.composer,
    origin: score.origin,
    searchText: score.searchText,
    to: `/scores/${score.slug}`,
  }
}

function localCardData(score: LocalScore, onDelete: () => void): ScoreCardData {
  const metadata = scoreMetadataFromSource(score.id, score.source)
  return {
    key: `local:${score.id}`,
    modifiedAt: Date.parse(score.updatedAt ?? '') || Date.parse(score.createdAt) || 0,
    isLocal: true,
    title: metadata.title,
    titleSortKey: '',
    severity: metadata.diagnosticSeverity,
    keySignature: metadata.keySignature,
    timeSignature: metadata.timeSignature,
    tempo: metadata.tempo,
    hasLyrics: metadata.hasLyrics,
    hasBass: metadata.hasBass,
    singer: metadata.singer,
    composer: metadata.composer,
    origin: metadata.origin,
    searchText: metadata.searchText,
    to: `/scores/${score.id}`,
    onDelete,
  }
}

export function ScoresPage() {
  const headerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const header = headerRef.current
    if (!header) return
    const update = () => header.parentElement?.style.setProperty('--library-header-height', `${header.getBoundingClientRect().height}px`)
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(header)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const [exportingBook, setExportingBook] = useState(false)
  const [resourceState, setResourceState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [resourceAttempt, setResourceAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<LibraryView>(() => {
    try {
      const stored = localStorage.getItem('m3n:library-view')
      return stored === 'alphabetical' || stored === 'modified' ? stored : 'category'
    } catch { return 'category' }
  })
  const [favorites, setFavorites] = useState(readScoreFavorites)
  const [favoriteError, setFavoriteError] = useState('')
  const toggleFavorite = (key: string) => {
    const next = new Set(favorites)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setFavorites(next)
    setFavoriteError(writeScoreFavorites(next) ? '' : '收藏暂存于本次页面，浏览器未能保存。')
  }
  const categorized = view === 'category'
  const [localScores, setLocalScores] = useState<LocalScore[]>(() => listLocalScores())
  const cards = useMemo(() => {
    const locals = localScores.map((score) => localCardData(score, () => {
      if (window.confirm('确定删除这首本地乐谱吗？')) {
        deleteLocalScore(score.id)
        setLocalScores(listLocalScores())
      }
    }))
    return [...locals, ...sortScoresByTitle(presetScores.map(presetCardData))]
  }, [localScores])
  const scores = useMemo(
    () => {
      const matching = cards.filter(card => matchesScoreSearch(card, query))
      return view === 'modified' ? sortScoresByModifiedTime(matching)
        : view === 'alphabetical' ? favoriteFirst(matching, favorites) : matching
    },
    [cards, query, view, favorites],
  )
  const groups = useMemo(() => {
    const grouped = new Map<string, { initial: string; title: string; order: number; items: ScoreCardData[] }>()
    for (const card of scores) {
      const isFavoriteGroup = view === 'alphabetical' && favorites.has(card.key)
      const initial = isFavoriteGroup ? '★' : card.isLocal ? '☆' : categorized ? card.category?.id ?? 'other' : scoreTitleInitial(card.titleSortKey)
      const title = isFavoriteGroup ? '收藏' : card.isLocal ? '本地作品' : categorized ? card.category?.title ?? '其他曲目' : initial
      const order = card.isLocal ? -1 : card.category?.order ?? Number.MAX_SAFE_INTEGER
      const group = grouped.get(initial) ?? { initial, title, order, items: [] }
      group.items.push(card)
      grouped.set(initial, group)
    }
    const result = [...grouped.values()]
    if (categorized) {
      for (const group of result) if (group.initial !== '☆') {
        group.items.sort((a, b) => (a.category?.itemOrder ?? Number.MAX_SAFE_INTEGER) - (b.category?.itemOrder ?? Number.MAX_SAFE_INTEGER))
      }
      result.sort((a, b) => a.order - b.order)
    }
    return result
  }, [scores, categorized, view, favorites])
  const showIndex = view === 'alphabetical' && groups.length >= 3 && scores.length >= 12
  useEffect(() => {
    setLocalScores(listLocalScores())
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    // Only cancel this page's wait; readers and exports share the downloads.
    void preparePresetScores({ sourcesOnly: true, signal: controller.signal }).then(() => {
      if (!controller.signal.aborted) setResourceState('ready')
    }).catch(() => {
      if (!controller.signal.aborted) setResourceState('error')
    })
    return () => controller.abort()
  }, [resourceAttempt])
  const resourceLabel = resourceState === 'loading' ? '正在加载乐谱' : resourceState === 'error' ? '加载失败，点击重试' : '导出全量谱集'
  return (
    <main className="score-library-page">
      <div ref={headerRef} className="library-page-header">
      <TopNav showTools showLibrary={false} actions={<button
        type="button"
        className="action-button"
        aria-label={resourceLabel}
        title={resourceLabel}
        aria-busy={resourceState === 'loading'}
        disabled={resourceState === 'loading'}
        onClick={() => {
          if (resourceState === 'error') {
            setResourceState('loading')
            setResourceAttempt(attempt => attempt + 1)
          } else setExportingBook(true)
        }}
      ><NavActionIcon action={resourceState === 'loading' ? 'loading' : resourceState === 'error' ? 'retry' : 'print'} /><span className="nav-action-label">{resourceState === 'loading' ? '加载中' : resourceState === 'error' ? '重试加载' : '导出谱集'}</span></button>} />
        <section className="library-toolbar">
          <h1>乐谱库</h1>
          <div className="library-search-actions">
            <label className="score-search">
              <input
                type="search"
                aria-label="搜索乐谱"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder="搜索曲名、词、低、本地、调号、拍号…"
              />
            </label>
            <button type="button" className="library-view-toggle" aria-label="切换曲库展示方式" title={viewTitle[view]} onClick={() => {
              const next = nextLibraryView[view]
              setView(next)
              try { localStorage.setItem('m3n:library-view', next) } catch { /* Browsing still works without storage. */ }
            }}><NavActionIcon action="sort" /></button>
          </div>
        </section>
      </div>
      {exportingBook && <Suspense fallback={<ResourceLoadingDialog title="准备导出谱集" description="正在加载谱集导出模块…" progressLabel="导出模块加载进度" onCancel={() => setExportingBook(false)} />}><ScorebookExportDialog onClose={() => setExportingBook(false)} /></Suspense>}
      {favoriteError && <p className="render-message" role="status">{favoriteError}</p>}
      <div className={`score-library${showIndex ? ' has-letter-index' : ''}`}>
        <div className="library-groups">
          <p className="library-sort-label" role="status" aria-label="当前排序方式">{viewLabel[view]}</p>
          {scores.length === 0 && (
            <p className="search-empty">没有找到匹配的乐谱。</p>
          )}
          {view === 'modified' && scores.length > 0 ? (
            <div className="score-list">
              {scores.map(({ key, ...cardProps }) => <ScoreCard key={key} {...cardProps} favorite={favorites.has(key)} onToggleFavorite={() => toggleFavorite(key)} />)}
            </div>
          ) : groups.map(({ initial, title, items }) => (
            <section className="library-group" id={`library-group-${initial}`} data-library-initial={initial} key={initial} aria-labelledby={`library-heading-${initial}`}>
              <h2 className="library-group-heading" id={`library-heading-${initial}`}>
                {title}
              </h2>
              <div className="score-list">
                {items.map(({ key, ...cardProps }) => <ScoreCard key={key} {...cardProps} favorite={favorites.has(key)} onToggleFavorite={() => toggleFavorite(key)} />)}
              </div>
            </section>
          ))}
        </div>
        {showIndex && <LibraryIndex initials={groups.map(group => group.initial)} />}

      </div>
    </main>
  )
}
