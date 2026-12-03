import { Suspense } from 'react'
import { useLocation, useRoutes } from 'react-router-dom'
import { ResourceLoadingHost } from './components/ResourceLoadingDialog'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { routes } from './app-routes'
import { TopNav } from './components/TopNav'

function AppRoutes() {
  return useRoutes(routes)
}

export default function App() {
  const { pathname } = useLocation()
  return (
    <AppErrorBoundary>
      <ResourceLoadingHost />
      <Suspense key={pathname} fallback={<main><TopNav showLibrary={false} /><div className="page-status" role="status">正在加载页面…</div></main>}>
        <AppRoutes />
      </Suspense>
    </AppErrorBoundary>
  )
}
