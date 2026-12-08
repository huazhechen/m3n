import { defineConfig } from '@playwright/test'
import { chromiumLaunchOptions } from './tools/lib/chromium-options.mjs'

const previewPort = Number(process.env.M3N_E2E_PORT ?? 4173)
const previewOutput = process.env.M3N_E2E_OUTPUT_DIR ?? `.tmp/playwright-dist-${previewPort}`
const browserName = process.env.M3N_E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium'

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: `.tmp/playwright-results-${previewPort}`,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: `.tmp/playwright-timing-${previewPort}.json` }]],
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${previewPort}`,
    browserName,
    launchOptions: browserName === 'chromium' ? chromiumLaunchOptions() : undefined,
    headless: true,
    // Network-failure tests exercise HTTP directly.
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `${process.env.M3N_E2E_SKIP_BUILD === '1' ? '' : `VITE_BASE_URL=/ npm run build -- --outDir ${previewOutput} && `}node tools/serve-built-web.mjs --root=${previewOutput} --port=${previewPort}`,
    url: `http://127.0.0.1:${previewPort}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
