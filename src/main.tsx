import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, matchRoutes } from 'react-router-dom'
import './index.css'
import App from './App'
import { preloadInitialRoute, routes } from './app-routes'
import { initializeCatalog, presetScores, preparePresetScores } from './lib/samples'
import { readNotationMode } from './lib/renderer-settings'
import { initializeStandaloneSafeArea } from './lib/standalone-safe-area'

initializeStandaloneSafeArea()
const catalogReady = initializeCatalog()
const pageReady = preloadInitialRoute(location, import.meta.env.BASE_URL)
const reader = matchRoutes(routes, location.pathname, import.meta.env.BASE_URL)?.find(
  ({ route }) => route.path === '/:slug' || route.path === ':slug',
)
if (reader) {
  // Code, font installation and source downloads need no shared layout state.
  void import('./lib/render-score').then(module => module.prepareScoreRendering(readNotationMode())).catch(() => {})
  if (reader.route.path === ':slug') {
    void import('./lib/works').then(module => module.loadWorkScore(reader.params.slug!)).catch(() => {})
  } else {
    void catalogReady.then(() => {
      if (presetScores.some(score => score.slug === reader.params.slug)) return preparePresetScores()
    }).catch(() => {})
  }
}

Promise.all([catalogReady, pageReady]).then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)).catch(() => {
  const root = document.getElementById('root')!
  root.textContent = '曲库加载失败，请检查网络后重试。'
  const retry = document.createElement('button')
  retry.textContent = '重新加载'
  retry.onclick = () => location.reload()
  root.append(retry)
})
