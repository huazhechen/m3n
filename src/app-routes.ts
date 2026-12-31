import { createElement } from 'react'
import { matchRoutes, Navigate } from 'react-router-dom'
import { loadablePage } from './lib/loadable-page'
import type { PageHeader } from './components/TopNav'

const documentation = loadablePage(() => import('./pages/DocumentationPage').then(module => module.DocumentationPage))
const editor = loadablePage(() => import('./pages/EditorPage').then(module => module.EditorPage))
const scores = loadablePage(() => import('./pages/ScoresPage').then(module => module.ScoresPage))
const reader = loadablePage(() => import('./pages/ScoreReaderPage').then(module => module.ScoreReaderPage))
const works = loadablePage(() => import('./pages/WorksPage').then(module => module.WorksPage))
const worksLayout = loadablePage(() => import('./pages/WorksLayout').then(module => module.WorksLayout))
const scales = loadablePage(() => import('./pages/HarmonicaScalesPage').then(module => module.HarmonicaScalesPage))
const tunings = loadablePage(() => import('./pages/HarmonicaTuningsPage').then(module => module.HarmonicaTuningsPage))
const metronome = loadablePage(() => import('./pages/MetronomePage').then(module => module.MetronomePage))
const paletteReview = loadablePage(() => import('./pages/PaletteReviewPage').then(module => module.PaletteReviewPage))
const sightReading = loadablePage(() => import('./pages/SightReadingPage').then(module => module.SightReadingPage))

export const routes = [
  { path: '/', header: 'library' as const, element: createElement(scores.Page), preload: scores.preload },
  { path: '/editor/:scoreId?', header: 'editor' as const, element: createElement(editor.Page), preload: editor.preload },
  { path: '/editor/docs', header: 'documentation' as const, element: createElement(documentation.Page), preload: documentation.preload },
  { path: '/tools/palettes', header: 'tool' as const, element: createElement(paletteReview.Page), preload: paletteReview.preload },
  { path: '/tools/scales', header: 'tool' as const, element: createElement(scales.Page), preload: scales.preload },
  { path: '/tunes', header: 'tool' as const, element: createElement(tunings.Page), preload: tunings.preload },
  { path: '/tools/metronome', header: 'tool' as const, element: createElement(metronome.Page), preload: metronome.preload },
  { path: '/tools/sight-reading/history', header: 'tool' as const, element: createElement(sightReading.Page), preload: sightReading.preload },
  { path: '/tools/sight-reading', header: 'tool' as const, element: createElement(sightReading.Page), preload: sightReading.preload },
  { path: '/:slug', header: 'reader' as const, element: createElement(reader.Page), preload: reader.preload },
  { path: '/works', element: createElement(worksLayout.Page), preload: worksLayout.preload, children: [
    { index: true as const, header: 'works' as const, element: createElement(works.Page), preload: works.preload },
    { path: ':slug', header: 'work-reader' as const, element: createElement(reader.Page, { collection: 'works' }), preload: reader.preload },
    { path: ':scoreId/edit', header: 'editor' as const, element: createElement(editor.Page, { collection: 'works' }), preload: editor.preload },
  ] },
  { path: '*', element: createElement(Navigate, { to: '/', replace: true }), preload: scores.preload },
]

export function routePageHeader(pathname: string): PageHeader {
  const matches = matchRoutes(routes, pathname) ?? []
  return matches[matches.length - 1]?.route.header ?? 'library'
}

export async function preloadInitialRoute({ pathname }: Pick<Location, 'pathname'>, basename: string) {
  const matches = matchRoutes(routes, pathname, basename) ?? []
  const pending: Promise<unknown>[] = matches.map(({ route }) => route.preload())
  await Promise.all(pending)
}
