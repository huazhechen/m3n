import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { checkScoreWidths } from './tools/score-width-artifacts.ts'
import { widthCacheVersion } from './tools/width-cache-version.ts'
import { scoreCatalogPlugin } from './tools/score-catalog-plugin.ts'
import { worksCatalogPlugin } from './tools/works-catalog-plugin.ts'

// https://vite.dev/config/
export default defineConfig({
  define: { 'import.meta.env.VITE_WIDTH_CACHE_VERSION': JSON.stringify(widthCacheVersion(import.meta.dirname)), 'import.meta.env.VITE_COMMIT_HASH': JSON.stringify(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim()) },
  base: process.env.VITE_BASE_URL ?? '/',
  plugins: [{ name: 'check-score-widths', apply: 'build', buildStart() { checkScoreWidths() } }, react(), scoreCatalogPlugin(), worksCatalogPlugin()],
  build: {
    // Content hashes in filenames version assets independently of Git commits.
    assetsDir: 'assets',
    chunkSizeWarningLimit: 800,
  },
})
