import { MarkdownBook } from '../components/MarkdownBook'
import { TopNav } from '../components/TopNav'
import guide from '../../docs/GUIDE.md?raw'
import { Navigate, useLocation } from 'react-router-dom'
import { documentationLocation } from '../lib/docs-navigation'
import { useState } from 'react'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'

export function DocumentationPage() {
  const location = useLocation()
  const [notationMode, setNotationMode] = useState<NotationMode>(() => {
    try {
      const mode = localStorage.getItem('m3n:document-notation-mode')
      return mode === 'staff' || mode === 'fixed' ? mode : 'movable'
    } catch { return 'movable' }
  })
  const changeNotationMode = (mode: NotationMode) => {
    setNotationMode(mode)
    try { localStorage.setItem('m3n:document-notation-mode', mode) } catch { /* Storage is optional. */ }
  }
  const canonical = documentationLocation(location.search, location.hash)
  if (canonical.search !== location.search || canonical.hash !== location.hash) {
    return <Navigate to={{ pathname: location.pathname, ...canonical }} replace />
  }
  return <main className="home-page documentation-page">
    <TopNav actions={<div className="document-notation-selector" role="group" aria-label="文档示例谱式" title="整页示例的谱式">
      {NOTATION_MODES.map(mode => <button key={mode.value} type="button" aria-pressed={notationMode === mode.value} onClick={() => changeNotationMode(mode.value)}>{mode.label}</button>)}
    </div>} />
    <MarkdownBook source={guide} notationMode={notationMode} />
  </main>
}
