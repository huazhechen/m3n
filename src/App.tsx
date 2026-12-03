import { Suspense } from 'react'
import { useLocation, useRoutes } from 'react-router-dom'
import { ResourceLoadingHost } from './components/ResourceLoadingDialog'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { routeLoadingHeader, routes } from './app-routes'
import { TopNav } from './components/TopNav'

function AppRoutes() {
  return useRoutes(routes)
}

function RouteLoading({ pathname }: { pathname: string }) {
  const header = routeLoadingHeader(pathname)
  const nav = <TopNav reader={header === 'reader'} libraryHome={header === 'library'} showLibrary={false} />
  return <main className={header && `score-${header}-page`}>
    {header === 'library' ? <div className="library-page-header">{nav}</div> : nav}
    <div className="page-status" role="status">正在加载页面…</div>
  </main>
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <AppErrorBoundary>
      <ResourceLoadingHost />
      <Suspense key={pathname} fallback={<RouteLoading pathname={pathname} />}>
        <AppRoutes />
      </Suspense>
    </AppErrorBoundary>
  )
}
