import type { ComponentPropsWithoutRef, FocusEvent, ReactElement, ReactNode } from 'react'
import { createElement, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { documentSections, flattenDocumentSections, slugify, type DocumentSection } from '../lib/docs-navigation'
import { escapeTableCodePipes } from '../lib/markdown-table'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { prepareDocumentPrint } from '../lib/document-print'
import { NotationEditor } from './NotationEditor'
import { NavActionIcon } from './TopNav'

type MarkdownBookProps = {
  source: string
}

function TocSection({ section, activeHeadingId, onSelect }: {
  section: DocumentSection
  activeHeadingId: string
  onSelect: (id: string) => void
}) {
  const active = flattenDocumentSections([section]).some(heading => heading.id === activeHeadingId)
  const hasChildren = section.children.length > 0
  return <section className={`toc-section ${active ? 'active' : ''}`}>
    <button type="button" className={hasChildren ? 'toc-section-heading' : `toc-leaf ${active ? 'active' : ''}`}
      aria-current={section.id === activeHeadingId ? 'location' : undefined}
      aria-expanded={hasChildren ? active : undefined} onClick={() => onSelect(section.id)}>
      {section.title}
    </button>
    {active && hasChildren && <div className="toc-subsections">
      {section.children.map(child => <TocSection key={child.id} section={child} activeHeadingId={activeHeadingId} onSelect={onSelect} />)}
    </div>}
  </section>
}

const DocumentScoreWidth = createContext(800)
const DocumentCornerPlayback = createContext(false)
const DocumentNotation = createContext<{ mode: NotationMode; onChange: (mode: NotationMode) => void }>({ mode: 'movable', onChange: () => {} })

function MarkdownTitle(props: ComponentPropsWithoutRef<'h1'>) {
  const { mode: selected, onChange } = useContext(DocumentNotation)
  return <div className="document-title-row"><h1 {...props} /><div className="document-notation-selector" role="group" aria-label="文档示例谱式">{NOTATION_MODES.map(mode => <button key={mode.value} type="button" aria-pressed={selected === mode.value} onClick={() => onChange(mode.value)}>{mode.label}</button>)}</div></div>
}

function DocumentExample({ source, notationMode, cornerPlayback, previewWidth }: {
  source: string; notationMode: NotationMode; cornerPlayback: boolean; previewWidth: number
}) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(() => typeof IntersectionObserver !== 'function')
  useEffect(() => {
    if (ready || !host.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setReady(true)
    }, { rootMargin: '800px 0px' })
    observer.observe(host.current)
    return () => {
      observer.disconnect()
    }
  }, [ready])
  useEffect(() => {
    let draw: Awaited<ReturnType<typeof prepareDocumentPrint>> | undefined
    let current = true
    let printed: HTMLElement | undefined
    void prepareDocumentPrint(notationMode).then(value => { if (current) draw = value }).catch(() => { /* The score renderer reports resource failures. */ })
    const cleanup = () => { printed?.remove(); printed = undefined; host.current?.classList.remove('has-print-score') }
    const print = () => {
      cleanup()
      if (draw && host.current) {
        printed = draw(source, previewWidth)
        host.current.append(printed)
        host.current.classList.add('has-print-score')
      }
    }
    window.addEventListener('beforeprint', print)
    window.addEventListener('afterprint', cleanup)
    return () => {
      current = false
      cleanup()
      window.removeEventListener('beforeprint', print)
      window.removeEventListener('afterprint', cleanup)
    }
  }, [source, notationMode, previewWidth])
  return <div className="document-example" ref={host}>
    {ready
      ? <NotationEditor embedded playbackOnly notationMode={notationMode} cornerPlayback={cornerPlayback} previewWidth={previewWidth} initialSource={source} />
      : <div className="document-example-pending"><pre><code>{source}</code></pre></div>}
    <Link className="action-button" to="/editor" state={{ exampleSource: source }}>在编辑器试改</Link>
  </div>
}

function MarkdownCode(props: ComponentPropsWithoutRef<'code'>) {
  const previewWidth = useContext(DocumentScoreWidth)
  const cornerPlayback = useContext(DocumentCornerPlayback)
  const { mode: notationMode } = useContext(DocumentNotation)
  const className = props.className ?? ''
  const value = String(props.children ?? '').replace(/\n$/, '')
  if (className.includes('language-m3n')) {
    return <DocumentExample source={value} notationMode={notationMode} cornerPlayback={cornerPlayback} previewWidth={previewWidth} />
  }
  return <code className={className}>{props.children}</code>
}

function isCodeChild(node: ReactNode, language: string) {
  if (!node || typeof node !== 'object' || !('props' in node)) {
    return false
  }

  const child = node as ReactElement<{ className?: string }>
  return child.props.className?.includes(`language-${language}`) ?? false
}

export function MarkdownBook({ source }: MarkdownBookProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [isTocOpen, setIsTocOpen] = useState(false)
  const [activeHeadingId, setActiveHeadingId] = useState('')
  const tocRef = useRef<HTMLElement>(null)
  const tocToggleRef = useRef<HTMLButtonElement>(null)
  const activeHeadingIdRef = useRef('')
  const articleRef = useRef<HTMLElement>(null)
  const [scoreWidth, setScoreWidth] = useState(800)
  const [notationMode, setNotationMode] = useState<NotationMode>(() => {
    try {
      const mode = localStorage.getItem('m3n:document-notation-mode')
      return mode === 'staff' || mode === 'fixed' ? mode : 'movable'
    }
    catch { return 'movable' }
  })
  const changeNotationMode = useCallback((mode: NotationMode) => {
    setNotationMode(mode)
    try { localStorage.setItem('m3n:document-notation-mode', mode) } catch { /* Storage is optional. */ }
  }, [])
  const notationSettings = useMemo(() => ({ mode: notationMode, onChange: changeNotationMode }), [notationMode, changeNotationMode])
  useEffect(() => {
    const article = articleRef.current
    if (!article) return
    const updateWidth = () => {
      const style = getComputedStyle(article)
      const width = article.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      if (width <= 0) return
      // Native notes are 22 units high; solve for the shared layout width
      // before fitting every score to the document column.
      // Interface text is 3/8 of the shared control size; notes use 1/2.
      const fontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) * 4 / 3
      setScoreWidth(Math.max(320, Math.round(width * 22 / fontSize)))
    }
    const observer = new ResizeObserver(updateWidth)
    observer.observe(article)
    window.addEventListener('resize', updateWidth)
    updateWidth()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateWidth)
    }
  }, [])
  const sections = useMemo(() => documentSections(source), [source])
  const headings = useMemo(() => flattenDocumentSections(sections), [sections])

  useEffect(() => {
    const targetId = location.hash ? decodeURIComponent(location.hash.slice(1)) : ''
    activeHeadingIdRef.current = targetId
    setActiveHeadingId(targetId)
    const frame = window.requestAnimationFrame(() => {
      if (targetId) {
        document.getElementById(targetId)?.scrollIntoView()
      } else {
        window.scrollTo(0, 0)
      }
    })

    return () => window.cancelAnimationFrame(frame)
  }, [source, location.hash])

  useEffect(() => {
    let frame = 0
    const headingIds = new Set(headings.map((heading) => heading.id))

    function updateActiveHeading() {
      frame = 0
      const headingElements = [...(articleRef.current?.querySelectorAll<HTMLHeadingElement>('h2[id], h3[id], h4[id], h5[id], h6[id]') ?? [])]
        .filter((heading) => headingIds.has(heading.id))
      const readingPosition = window.scrollY + window.innerHeight * 0.25
      const currentHeading = headingElements.reduce<string>((currentId, heading) => (
        heading.getBoundingClientRect().top + window.scrollY <= readingPosition ? heading.id : currentId
      ), '')

      if (activeHeadingIdRef.current === currentHeading) {
        return
      }

      activeHeadingIdRef.current = currentHeading
      setActiveHeadingId(currentHeading)
      const hash = currentHeading ? `#${encodeURIComponent(currentHeading)}` : ''
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
    }

    function scheduleHeadingUpdate() {
      if (!frame) {
        frame = window.requestAnimationFrame(updateActiveHeading)
      }
    }

    scheduleHeadingUpdate()
    window.addEventListener('scroll', scheduleHeadingUpdate, { passive: true })
    window.addEventListener('resize', scheduleHeadingUpdate)
    const observer = articleRef.current ? new ResizeObserver(scheduleHeadingUpdate) : null
    if (articleRef.current) observer?.observe(articleRef.current)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', scheduleHeadingUpdate)
      window.removeEventListener('resize', scheduleHeadingUpdate)
      observer?.disconnect()
    }
  }, [headings])

  useEffect(() => {
    if (!isTocOpen) {
      return
    }

    function closeTocWhenPointerLeaves(event: PointerEvent) {
      const target = event.target
      if (
        target instanceof Node &&
        (tocRef.current?.contains(target) || tocToggleRef.current?.contains(target))
      ) {
        return
      }
      setIsTocOpen(false)
    }

    document.addEventListener('pointerdown', closeTocWhenPointerLeaves)
    return () => document.removeEventListener('pointerdown', closeTocWhenPointerLeaves)
  }, [isTocOpen])

  function closeTocWhenFocusLeaves(event: FocusEvent<HTMLElement>) {
    const nextFocus = event.relatedTarget
    if (
      nextFocus instanceof Node &&
      (tocRef.current?.contains(nextFocus) || tocToggleRef.current?.contains(nextFocus))
    ) {
      return
    }
    setIsTocOpen(false)
  }

  const selectSection = useCallback((headingId = '') => {
    navigate({ pathname: location.pathname, search: location.search, hash: headingId ? `#${headingId}` : '' })
    setIsTocOpen(false)
  }, [location.pathname, location.search, navigate])

  const markdownComponents = useMemo(() => ({
    h1: MarkdownTitle,
    ...Object.fromEntries((['h2', 'h3', 'h4', 'h5', 'h6'] as const).map(tag => [tag, (props: ComponentPropsWithoutRef<'h2'>) => {
      const title = String(props.children ?? '')
      const heading = headings.find(candidate => candidate.title === title)
      return createElement(tag, { ...props, id: heading?.id ?? slugify(title) })
    }])),
    pre(props: ComponentPropsWithoutRef<'pre'>) {
      if (isCodeChild(props.children, 'm3n')) {
        return <>{props.children}</>
      }
      return <pre>{props.children}</pre>
    },
    code: MarkdownCode,
    a(props: ComponentPropsWithoutRef<'a'>) {
      const href = props.href ?? ''
      return <a {...props} onClick={event => {
        if (href.startsWith('#')) {
          event.preventDefault()
          selectSection(decodeURIComponent(href.slice(1)))
        }
      }} />
    },
  }), [headings, selectSection])

  return (
    <div className="book-layout">
      <aside
        ref={tocRef}
        id="docs-toc"
        className={`book-toc ${isTocOpen ? 'is-open' : ''}`}
        onBlur={closeTocWhenFocusLeaves}
      >
        <span className="eyebrow">目录</span>
        <nav className="toc-tree" aria-label="文档目录">
          <section className="toc-group active">
            <button type="button" className="toc-root" onClick={() => selectSection()}>
              <strong>指南</strong>
              <span>入门教程与完整语法参考</span>
            </button>
            <div className="toc-children">
              {sections.map(section => <TocSection key={section.id} section={section} activeHeadingId={activeHeadingId} onSelect={selectSection} />)}
            </div>
          </section>
        </nav>
      </aside>
      <article ref={articleRef} className="markdown-panel">
          <DocumentNotation.Provider value={notationSettings}>
          <DocumentScoreWidth.Provider value={scoreWidth}>
          <DocumentCornerPlayback.Provider value={true}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={markdownComponents}
          >
            {escapeTableCodePipes(source)}
          </ReactMarkdown>
          </DocumentCornerPlayback.Provider>
          </DocumentScoreWidth.Provider>
          </DocumentNotation.Provider>
        <button
          ref={tocToggleRef}
          type="button"
          className="doc-toc-toggle"
          aria-expanded={isTocOpen}
          aria-controls="docs-toc"
          aria-label="目录"
          title="目录"
          onClick={() => setIsTocOpen((open) => !open)}
        >
          <NavActionIcon action="more" />
        </button>
      </article>
    </div>
  )
}
