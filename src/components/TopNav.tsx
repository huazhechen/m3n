import { NAV_ACTIONS as navActions } from '../lib/nav-icons'
import { Link, NavLink } from 'react-router-dom'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import brandIconUrl from '../assets/brand/favicon.svg?no-inline'
import { buildVersion } from '../lib/build-version'

const siteName = '谱间'



export type PageHeader = 'library' | 'works' | 'reader' | 'work-reader' | 'editor' | 'tool'
export const PageHeaderContext = createContext<PageHeader>('library')

export function isReaderHeader(page: PageHeader) {
  return page === 'reader' || page === 'work-reader'
}

export function NavActionIcon({ action }: { action: keyof typeof navActions }) {
  const icon = navActions[action]
  return <svg className={action === 'loading' ? 'nav-loading-icon' : undefined} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icon.path} />
    {'filledCircles' in icon && icon.filledCircles.map((circle, index) => <circle key={index} {...circle} fill="currentColor" stroke="none" />)}
  </svg>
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

type MorePopover = { id: string; open: boolean; popoverTarget?: string; onClick?: () => void }

function MoreButton({ open, id, popoverTarget, onClick }: { open: boolean; id?: string; popoverTarget?: string; onClick?: () => void }) {
  return <button type="button" className="action-button" aria-label="更多" title="更多" aria-expanded={open}
    aria-haspopup={id ? 'dialog' : undefined} aria-controls={id} popoverTarget={popoverTarget} onClick={onClick}>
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
