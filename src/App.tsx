import { Suspense } from 'react'
import { useRoutes } from 'react-router-dom'
import { ResourceLoadingHost } from './components/ResourceLoadingDialog'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { routes } from './app-routes'

function AppRoutes() {
  return useRoutes(routes)
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ResourceLoadingHost />
      <Suspense fallback={<div className="page-status" role="status">正在加载...</div>}>
        <AppRoutes />
      </Suspense>
    </AppErrorBoundary>
  )
}
