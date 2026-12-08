import { execFileSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { scoreCatalogPlugin } from './tools/score-catalog-plugin.ts'
import { worksCatalogPlugin } from './tools/works-catalog-plugin.ts'
import { e2eDocumentFixtures } from './tools/e2e-document-fixtures.ts'

// Offline engraving uses the archived subsets. Browser engraving uses system CJK.
const systemCjkFonts: Plugin = {
  name: 'system-cjk-fonts',
  enforce: 'pre',
  transform(source, id) {
    if (!/\/numbered-notation\/(?:dist|src)\/font-resources\.[jt]s$/.test(id)) return
    return source.replace(/^export const CJK_FONTS = \[[\s\S]*?^\](?: as const)?;?/m, 'export const CJK_FONTS = [];')
  },
}

export default defineConfig({
  define: { 'import.meta.env.VITE_COMMIT_HASH': JSON.stringify(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim()) },
  base: process.env.VITE_BASE_URL ?? '/',
  plugins: [systemCjkFonts, process.env.M3N_E2E_FIXTURES === '1' && e2eDocumentFixtures(), react(), scoreCatalogPlugin(), worksCatalogPlugin()],
  build: {
    // Content hashes in filenames version assets independently of Git commits.
    assetsDir: 'assets',
    chunkSizeWarningLimit: 800,
  },
})
