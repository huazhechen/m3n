import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { scoreCatalogPlugin } from './tools/score-catalog-plugin.ts'
import { worksCatalogPlugin } from './tools/works-catalog-plugin.ts'
import { e2eDocumentFixtures } from './tools/e2e-document-fixtures.ts'
import { readerLayoutPlugin } from './tools/reader-layout-plugin.ts'
import { harmonicaTuningSvgPlugin } from './tools/harmonica-tuning-svg-plugin.ts'

export default defineConfig({
  define: { 'import.meta.env.VITE_COMMIT_HASH': JSON.stringify(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim()) },
  base: process.env.VITE_BASE_URL ?? '/',
  plugins: [process.env.M3N_E2E_FIXTURES === '1' && e2eDocumentFixtures(), react(), scoreCatalogPlugin(), worksCatalogPlugin(), readerLayoutPlugin(), harmonicaTuningSvgPlugin()],
  build: {
    // Content hashes in filenames version assets independently of Git commits.
    assetsDir: 'assets',
    chunkSizeWarningLimit: 800,
  },
})
