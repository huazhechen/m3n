import { MarkdownBook } from '../components/MarkdownBook'
import { TopNav } from '../components/TopNav'
import guide from '../../docs/GUIDE.md?raw'
import { Navigate, useLocation } from 'react-router-dom'
import { documentationLocation } from '../lib/docs-navigation'

export function DocumentationPage() {
  const location = useLocation()
  const canonical = documentationLocation(location.search, location.hash)
  if (canonical.search !== location.search || canonical.hash !== location.hash) {
    return <Navigate to={{ pathname: location.pathname, ...canonical }} replace />
  }
  return <main className="home-page"><TopNav /><MarkdownBook source={guide} /></main>
}
