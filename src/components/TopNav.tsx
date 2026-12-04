import { Link, NavLink } from 'react-router-dom'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import brandIconUrl from '../assets/brand/favicon.svg?no-inline'
import { buildVersion } from '../lib/build-version'

const siteName = '谱间'

const navActions = {
  home: { label: '主页', path: 'm3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7' },
  more: { label: '更多', path: 'M4 6h16M4 12h16M4 18h16' },
  reading: { label: '阅读设置', path: 'M4 5h7v15H4ZM14 5h6v15h-6M7 9h1m-1 4h1m9-4h1m-1 4h1' },
  metronome: { label: '节拍器', path: 'm9 3-5 18h16L15 3ZM8 16h8M12 16l5-9' },
  loading: { label: '加载中', path: 'M12 3a9 9 0 1 1-9 9' },
  retry: { label: '重新加载', path: 'M20 7v5h-5M20 12a8 8 0 1 0-2 5' },
  tools: { label: '工具', path: 'M9 7V4h6v3M4 7h16v13H4ZM4 12h6m4 0h6M10 11h4v3h-4Z' },
  scales: { label: '音阶', path: 'M4 18V6m5 12V9m5 9V4m5 14V7M2 18h20' },
  alphabetical: { label: '首字母排序', path: 'm3 15 3-10 3 10M4 12h4M12 5h6l-6 10h6M21 4v16m-2-2 2 2 2-2' },
  category: { label: '分类展示', path: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z' },
  sort: { label: '排序', path: 'M4 6h12M4 12h8M4 18h4M18 10v10m-3-3 3 3 3-3' },
  print: { label: '打印', path: 'M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7ZM16 11h1' },
  edit: { label: '编辑', path: 'm15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14ZM4 20h16' },
  library: { label: '乐谱库', path: 'M3 4h5v16H3ZM10 4h5v16h-5ZM17 5l4-1 3 15-4 1Z' },
  guide: { label: '指南', path: 'M12 5C9 3 6 3 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1ZM12 5v15M6 8h3M6 12h3M15 8h3M15 12h3' },
  manual: { label: '手册', path: 'M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM5 3v18M11 3v8l3-2 3 2V3M9 16h6' },
}

export type PageHeader = 'library' | 'works' | 'reader' | 'work-reader' | 'editor' | 'tool'
export const PageHeaderContext = createContext<PageHeader>('library')

export function isReaderHeader(page: PageHeader) {
  return page === 'reader' || page === 'work-reader'
}

export function NavActionIcon({ action }: { action: keyof typeof navActions }) {
  return <svg className={action === 'loading' ? 'nav-loading-icon' : undefined} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navActions[action].path} /></svg>
}

export function NavActionContent({ action }: { action: keyof typeof navActions }) {
  return <><NavActionIcon action={action} /><span className="nav-action-label">{navActions[action].label}</span></>
}

function PracticeToolLinks() {
  return <>
    <Link to="/tools/scales"><NavActionContent action="scales" /></Link>
    <Link to="/tools/metronome"><NavActionContent action="metronome" /></Link>
  </>
}

type MorePopover = { id: string; open: boolean }

function MoreButton({ open, id, onClick }: { open: boolean; id?: string; onClick?: () => void }) {
  return <button type="button" className="action-button" aria-label="更多" title="更多" aria-expanded={open}
    aria-haspopup={id ? 'dialog' : undefined} aria-controls={id} popoverTarget={id} onClick={onClick}>
    <NavActionContent action="more" />
  </button>
}

export function LibraryHomeLink() {
  return <Link to="/"><NavActionIcon action="home" /><span>回到主页</span></Link>
}

export function WorksIndexLink() {
  return <Link to="/works"><NavActionIcon action="library" /><span>返回独立作品</span></Link>
}

export function EditorDocumentationLinks() {
  return <>
    <Link to="/editor/docs?doc=guide"><NavActionContent action="guide" /></Link>
    <Link to="/editor/docs?doc=manual"><NavActionContent action="manual" /></Link>
  </>
}

function MoreMenu({ page }: { page: Exclude<PageHeader, 'tool'> }) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        menuRef.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])
  return <div className="tools-menu" ref={menuRef} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <MoreButton open={open} onClick={() => setOpen(value => !value)} />
    {open && <div className="tools-dropdown" onClick={event => {
      if ((event.target as Element).closest('a')) setOpen(false)
    }}>
      {page === 'library' || page === 'works' ? <>
        <PracticeToolLinks />
        <Link to="/editor"><NavActionIcon action="edit" /><span>制谱</span></Link>
      </> : <>
        {page === 'editor' && <EditorDocumentationLinks />}
        {page === 'work-reader' && <WorksIndexLink />}
        <LibraryHomeLink />
      </>}
    </div>}
  </div>
}

export function TopNav({ actions, morePopover }: { actions?: ReactNode; morePopover?: MorePopover }) {
  const page = useContext(PageHeaderContext)
  return (
    <header className={`top-nav${isReaderHeader(page) || morePopover ? ' reader-top-nav' : ''}`}>
      <NavLink to="/" className="brand-mark" aria-label={siteName}>
        <img src={brandIconUrl} width="28" height="28" alt="" aria-hidden="true" />
        {page === 'library' ? <h1 className="brand-library-title">{siteName}</h1>
          : <span className="brand-library-title">{siteName}</span>}
        {page === 'library' && <span className="brand-version" title={`版本 ${buildVersion}`}>{buildVersion.slice(0, 4)}</span>}
      </NavLink>
      {page !== 'tool' && <nav aria-label="主导航">
        {actions}
        {morePopover ? <MoreButton {...morePopover} /> : <MoreMenu page={page} />}
      </nav>}
    </header>
  )
}
