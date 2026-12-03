import { Suspense } from 'react'
import { useLocation } from 'react-router-dom'
import { TopNav } from '../components/TopNav'
import { ScoresPage } from './ScoresPage'
import { homeDocumentation, isHomeDocumentation } from '../lib/home-documentation-page'

export function HomePage() {
  const { search } = useLocation()
  if (!isHomeDocumentation(search)) return <ScoresPage />
  return <main className="home-page">
    <TopNav showTools />
    <Suspense fallback={<p role="status">正在加载...</p>}><homeDocumentation.Page /></Suspense>
  </main>
}
