import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, matchRoutes } from 'react-router-dom'
import './index.css'
import App from './App'
import { preloadInitialRoute, routes } from './app-routes'
import { initializeCatalog, presetScores, preparePresetScores } from './lib/samples'
import { readNotationMode } from './lib/renderer-settings'
import { initializeStandaloneSafeArea } from './lib/standalone-safe-area'
import { isLocalScoreId } from './lib/local-scores'

initializeStandaloneSafeArea()
const pageReady = preloadInitialRoute(location, import.meta.env.BASE_URL)
const matches = matchRoutes(routes, location.pathname, import.meta.env.BASE_URL)
const reader = matches?.find(({ route }) => route.path === '/:slug' || route.path === ':slug')
if (reader) {
  // Code, font installation and source downloads need no shared layout state.
  void import('./lib/render-score').then(module => module.prepareScoreRendering(readNotationMode())).catch(() => {})
  if (reader.route.path === ':slug') {
    void import('./lib/works').then(module => module.loadWorkScore(reader.params.slug!)).catch(() => {})
  } else if (!isLocalScoreId(reader.params.slug)) {
    void initializeCatalog().then(() => {
      if (presetScores.some(score => score.slug === reader.params.slug)) return preparePresetScores()
    }).catch(() => {})
  }
} else if (matches?.[matches.length - 1]?.route.path === '/') {
  void initializeCatalog().catch(() => {})
}

void pageReady.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)).catch(error => window.dispatchEvent(new CustomEvent('m3n:startup-error', { detail: String(error) })))
