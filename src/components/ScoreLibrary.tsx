import { recentScores } from '../lib/reading-memory'
import { Link } from 'react-router-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ScoreDiagnosticSeverity } from '@m3n/notation'
import type { PresetScore } from '../lib/samples'
import { NavActionIcon, TopNav } from './TopNav'
import { LibraryIndex } from './LibraryIndex'
import { groupScoreCards, matchesScoreSearch } from '@m3n/score-core/library'
import { readScoreFavorites, writeScoreFavorites } from '../lib/score-favorites'
import { useScorePopover } from '../hooks/useScorePopover'

type LibraryView = 'alphabetical' | 'category'
const nextLibraryView: Record<LibraryView, LibraryView> = { alphabetical: 'category', category: 'alphabetical' }
const viewTitle: Record<LibraryView, string> = { alphabetical: '当前首字母排序，点击切换为分类', category: '当前分类展示，点击切换为首字母' }
const viewLabel: Record<LibraryView, string> = { alphabetical: '首字母', category: '音乐类型' }

export type ScoreCardData = {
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
  editTo?: string
  onDelete?: () => void
}

function LocalScoreActions({ title, editTo, onDelete }: Pick<ScoreCardData, 'title' | 'editTo' | 'onDelete'>) {
  const menu = useScorePopover()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { open, close, panelProps } = menu
  useLayoutEffect(() => {
    const trigger = triggerRef.current
    const panel = panelProps.ref.current
    if (!open || !trigger || !panel) return
    const anchor = trigger.getBoundingClientRect()
    const bounds = panel.getBoundingClientRect()
    const top = anchor.bottom + 4 + bounds.height <= window.innerHeight - 8
      ? anchor.bottom + 4 : Math.max(8, anchor.top - bounds.height - 4)
    panel.style.top = `${top}px`
    panel.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - bounds.width - 8))}px`
  }, [open, panelProps.ref])
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open, close])
  return <>
    <button ref={triggerRef} type="button" className="score-card-actions-trigger" aria-label={`操作《${title}》`} title="编辑或删除"
      aria-haspopup="dialog" aria-expanded={menu.open} aria-controls={menu.id} {...menu.triggerProps}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
    </button>
    {createPortal(<div {...panelProps} role="dialog" aria-label={`操作《${title}》`} className="score-card-menu">
      {editTo && <Link className="score-card-edit" to={editTo} aria-label={`编辑《${title}》`} onClick={close}>编辑</Link>}
      {onDelete && <button type="button" className="score-card-delete" aria-label={`删除《${title}》`} onClick={() => { close(); onDelete() }}>删除</button>}
    </div>, document.body)}
  </>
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
  editTo,
  onDelete,
  favorite,
  onToggleFavorite,
  target,
}: ScoreCardData & { favorite: boolean; onToggleFavorite: () => void; target: string }) {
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
    <div className={className} id={target}>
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
      {isLocal && (editTo || onDelete) && <LocalScoreActions title={title} editTo={editTo} onDelete={onDelete} />}
    </div>
  )
}

export function ScoreLibrary({ title, cards, allowCategories = true, libraryHome = false, status }: {
  title: string
  cards: ScoreCardData[]
  allowCategories?: boolean
  libraryHome?: boolean
  status?: ReactNode
}) {
  const headerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const header = headerRef.current
    if (!header) return
    const update = () => {
      header.parentElement?.style.setProperty('--library-header-height', `${header.getBoundingClientRect().height}px`)
      header.parentElement?.style.setProperty('--library-viewport-height', `${window.innerHeight}px`)
    }
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(header)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const [query, setQuery] = useState('')
  const [view, setView] = useState<LibraryView>(() => {
    try {
      const stored = localStorage.getItem('m3n:library-view')
      return !allowCategories || stored === 'alphabetical' ? 'alphabetical' : 'category'
    } catch { return allowCategories ? 'category' : 'alphabetical' }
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
  const scores = useMemo(
    () => cards.filter(card => matchesScoreSearch(card, query)),
    [cards, query],
  )
  const groups = useMemo(() => {
    return groupScoreCards(scores, categorized, favorites)
  }, [scores, categorized, favorites])
  const recent = useMemo(() => recentScores(!libraryHome).flatMap(id => {
    const path = id.startsWith('works:') ? '/works/' + id.slice(6) : '/' + id
    const card = cards.find(item => item.to === path)
    return card ? [card] : []
  }), [cards, libraryHome])
  const showIndex = scores.length >= 12
  return (
    <main className={`score-library-page${categorized ? '' : ' is-alphabetical'}`}>
      <div ref={headerRef} className="library-page-header">
        <TopNav />
        <section className={`library-toolbar${libraryHome ? ' library-toolbar-home' : ''}`}>
          {!libraryHome && <h1>{title}</h1>}
          <div className="library-search-actions">
            <label className="score-search">
              <input
                type="search"
                aria-label={libraryHome ? '搜索乐谱' : '搜索独立作品'}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder="搜索曲名、词、低、本地、调号、拍号…"
              />
            </label>
            {allowCategories && <button type="button" className="library-view-toggle" aria-label="切换曲库展示方式" title={viewTitle[view]} onClick={() => {
              const next = nextLibraryView[view]
              setView(next)
              try { localStorage.setItem('m3n:library-view', next) } catch { /* Browsing still works without storage. */ }
            }}><NavActionIcon action={view} /></button>}
          </div>
        </section>
      </div>
      {status}
      {favoriteError && <p className="render-message" role="status">{favoriteError}</p>}
      <div className={`score-library${showIndex ? ' has-letter-index' : ''}`}>
        <div className="library-groups">
          <p className="library-sort-label" role="status" aria-label="当前排序方式">{viewLabel[view]}</p>
          {!status && scores.length === 0 && (
            <p className="search-empty">没有找到匹配的乐谱。</p>
          )}
          {!query.trim() && recent.length > 0 && <section className="library-group" aria-label="最近浏览">
            <h2 className="library-group-heading">最近浏览</h2>
            <div className="score-list">
              {recent.map(({ key, ...card }, index) => <ScoreCard key={key} {...card} target={`recent-score-${index}`}
                favorite={favorites.has(key)} onToggleFavorite={() => toggleFavorite(key)} />)}
            </div>
          </section>}
          {groups.map(({ initial, title, items }, groupIndex) => (
            <section className="library-group" id={`library-group-${initial}`} data-library-initial={initial} key={initial} aria-labelledby={`library-heading-${initial}`}>
              <h2 className="library-group-heading" id={`library-heading-${initial}`}>
                {title}
              </h2>
              <div className="score-list">
                {items.map(({ key, ...cardProps }, itemIndex) => <ScoreCard key={key} {...cardProps} target={`library-score-${groupIndex}-${itemIndex}`} favorite={favorites.has(key)} onToggleFavorite={() => toggleFavorite(key)} />)}
              </div>
            </section>
          ))}
        </div>
        {showIndex && <LibraryIndex groups={groups} alphabetical={!categorized} />}
      </div>
    </main>
  )
}
