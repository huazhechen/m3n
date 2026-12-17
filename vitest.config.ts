import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import { BaseSequencer } from 'vitest/node'
import { reuseLayoutModules } from './tools/layout-test-isolation'
import { testSettings } from './tools/vitest-settings'
import { scoreCatalogPlugin } from './tools/score-catalog-plugin.ts'
import { readerLayoutPlugin } from './tools/reader-layout-plugin.ts'

// Keep renderer modules in Vitest so file-local spies can intercept calls
// through their public entry points. The notation parser is pure and can use
// the emitted ESM and Node's module cache across renderer test files.
const packages = resolve(import.meta.dirname, 'packages')
const alias = Object.fromEntries(readdirSync(packages, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== 'notation').flatMap(entry => {
  const path = resolve(packages, entry.name)
  const { name, exports } = JSON.parse(readFileSync(resolve(path, 'package.json'), 'utf8')) as {
    name: string
    exports: Record<string, { import: string }>
  }
  return Object.entries(exports).map(([key, entry]) => [
    key === '.' ? name : `${name}/${key.slice(2)}`,
    resolve(path, entry.import.replace(/^\.\/dist\//, 'src/').replace(/\.js$/, '.ts')),
  ] as const)
}).sort(([a], [b]) => b.length - a.length))

class LayoutTestSequencer extends BaseSequencer {
  async sort(files: Parameters<BaseSequencer['sort']>[0]) {
    const ordered = await super.sort(files)
    return ordered.sort((a, b) => Number(reuseLayoutModules(b.moduleId)) - Number(reuseLayoutModules(a.moduleId)))
  }
}

export default defineConfig({
  resolve: { alias },
  define: { 'import.meta.env.VITE_COMMIT_HASH': JSON.stringify(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim()) },
  plugins: [scoreCatalogPlugin(), readerLayoutPlugin()],
  test: {
    ...testSettings,
    sequence: { sequencer: LayoutTestSequencer },
    server: { deps: { external: [/[/\\]packages[/\\]notation[/\\]dist[/\\]/] } },
    include: ['src/**/*.test.ts', 'worker/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'tools/{font-design,staff-text-design}.test.ts'],
    testTimeout: 30000,
  },
})
