import { createElement } from 'react'
import { matchRoutes, Navigate } from 'react-router-dom'
import { loadablePage } from './lib/loadable-page'

const documentation = loadablePage(() => import('./pages/DocumentationPage').then(module => module.DocumentationPage))
const editor = loadablePage(() => import('./pages/EditorPage').then(module => module.EditorPage))
const scores = loadablePage(() => import('./pages/ScoresPage').then(module => module.ScoresPage))
const reader = loadablePage(() => import('./pages/ScoreReaderPage').then(module => module.ScoreReaderPage))
const works = loadablePage(() => import('./pages/WorksPage').then(module => module.WorksPage))
const worksLayout = loadablePage(() => import('./pages/WorksLayout').then(module => module.WorksLayout))
const scales = loadablePage(() => import('./pages/HarmonicaScalesPage').then(module => module.HarmonicaScalesPage))
const metronome = loadablePage(() => import('./pages/MetronomePage').then(module => module.MetronomePage))

export const routes = [
  { path: '/', loadingHeader: 'library' as const, element: createElement(scores.Page), preload: scores.preload },
  { path: '/editor/:scoreId?', element: createElement(editor.Page), preload: editor.preload },
  { path: '/editor/docs', element: createElement(documentation.Page), preload: documentation.preload },
  { path: '/tools/scales', element: createElement(scales.Page), preload: scales.preload },
  { path: '/tools/metronome', element: createElement(metronome.Page), preload: metronome.preload },
  { path: '/:slug', loadingHeader: 'reader' as const, element: createElement(reader.Page), preload: reader.preload },
  { path: '/works', element: createElement(worksLayout.Page), preload: worksLayout.preload, children: [
    { index: true as const, element: createElement(works.Page), preload: works.preload },
    { path: ':slug', loadingHeader: 'reader' as const, element: createElement(reader.Page, { collection: 'works' }), preload: reader.preload },
    { path: ':scoreId/edit', element: createElement(editor.Page, { collection: 'works' }), preload: editor.preload },
  ] },
  { path: '*', element: createElement(Navigate, { to: '/', replace: true }), preload: scores.preload },
]

export function routeLoadingHeader(pathname: string) {
  return matchRoutes(routes, pathname)?.at(-1)?.route.loadingHeader
}

export async function preloadInitialRoute({ pathname }: Pick<Location, 'pathname'>, basename: string) {
  // Let the usual React error boundary handle failed page imports.
  const matches = matchRoutes(routes, pathname, basename) ?? []
  const pending: Promise<unknown>[] = matches.map(({ route }) => route.preload())
  await Promise.allSettled(pending)
}
