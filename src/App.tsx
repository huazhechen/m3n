import { Suspense, useLayoutEffect } from 'react'
import { useLocation, useRoutes } from 'react-router-dom'
import { ResourceLoadingHost } from './components/ResourceLoadingDialog'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { routePageHeader, routes } from './app-routes'
import { isReaderHeader, PageHeaderContext, TopNav, type PageHeader } from './components/TopNav'

function AppRoutes() {
  return useRoutes(routes)
}

function RouteLoading({ page }: { page: PageHeader }) {
  const library = page === 'library' || page === 'works'
  return <main className={library ? 'score-library-page' : isReaderHeader(page) ? 'score-reader-page' : page === 'documentation' ? 'home-page documentation-page' : undefined}>
    {library ? <div className="library-page-header"><TopNav /></div> : <TopNav />}
    <div className="page-status" role="status">正在加载页面…</div>
  </main>
}

export default function App() {
  const { pathname } = useLocation()
  const page = routePageHeader(pathname)
  useLayoutEffect(() => { window.dispatchEvent(new Event('m3n:ready')) }, [])
  return (
    <AppErrorBoundary>
      <ResourceLoadingHost />
      <PageHeaderContext value={page}>
        <Suspense key={pathname} fallback={<RouteLoading page={page} />}>
          <AppRoutes />
        </Suspense>
      </PageHeaderContext>
    </AppErrorBoundary>
  )
}
