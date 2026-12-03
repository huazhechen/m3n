import { createElement } from 'react'
import { matchRoutes, Navigate } from 'react-router-dom'
import { loadablePage } from './lib/loadable-page'
import { homeDocumentation, isHomeDocumentation } from './lib/home-documentation-page'

const home = loadablePage(() => import('./pages/HomePage').then(module => module.HomePage))
const editor = loadablePage(() => import('./pages/EditorPage').then(module => module.EditorPage))
const scores = loadablePage(() => import('./pages/ScoresPage').then(module => module.ScoresPage))
const reader = loadablePage(() => import('./pages/ScoreReaderPage').then(module => module.ScoreReaderPage))
const works = loadablePage(() => import('./pages/WorksPage').then(module => module.WorksPage))
const worksLayout = loadablePage(() => import('./pages/WorksLayout').then(module => module.WorksLayout))
const tools = loadablePage(() => import('./pages/ToolsPage').then(module => module.ToolsPage))
const icons = loadablePage(() => import('./pages/IconsPage').then(module => module.IconsPage))
const scales = loadablePage(() => import('./pages/HarmonicaScalesPage').then(module => module.HarmonicaScalesPage))
const metronome = loadablePage(() => import('./pages/MetronomePage').then(module => module.MetronomePage))

export const routes = [
  { path: '/', element: createElement(home.Page), preload: home.preload },
  { path: '/editor/:scoreId?', element: createElement(editor.Page), preload: editor.preload },
  { path: '/scores', element: createElement(scores.Page), preload: scores.preload },
  { path: '/icons', element: createElement(icons.Page), preload: icons.preload },
  { path: '/tools', element: createElement(tools.Page), preload: tools.preload },
  { path: '/tools/scales', element: createElement(scales.Page), preload: scales.preload },
  { path: '/tools/metronome', element: createElement(metronome.Page), preload: metronome.preload },
  { path: '/scores/:slug', element: createElement(reader.Page), preload: reader.preload },
  { path: '/works', element: createElement(worksLayout.Page), preload: worksLayout.preload, children: [
    { index: true as const, element: createElement(works.Page), preload: works.preload },
    { path: ':slug', element: createElement(reader.Page, { collection: 'works' }), preload: reader.preload },
    { path: ':scoreId/edit', element: createElement(editor.Page, { collection: 'works' }), preload: editor.preload },
  ] },
  { path: '*', element: createElement(Navigate, { to: '/', replace: true }), preload: home.preload },
]

export async function preloadInitialRoute({ pathname, search }: Pick<Location, 'pathname' | 'search'>, basename: string) {
  // Let the usual React error boundary handle failed page imports.
  const matches = matchRoutes(routes, pathname, basename) ?? []
  const pending: Promise<unknown>[] = matches.map(({ route }) => route.preload())
  if (matches.at(-1)?.route.path === '/' && isHomeDocumentation(search)) pending.push(homeDocumentation.preload())
  await Promise.allSettled(pending)
}
