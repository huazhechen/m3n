import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scorebookBrowserEntry } from './scorebook-browser-entry.mjs'

/** End the bundler process before launching a browser, releasing native caches too. */
export async function buildBrowserTestBundle(options) {
  const shared = process.env.M3N_BROWSER_FIXTURE_BUNDLE_DIR
  const requested = options.outDir
  if (shared) {
    mkdirSync(shared, { recursive: true })
    if (existsSync(join(shared, 'bundle.js'))) {
      mkdirSync(requested, { recursive: true })
      for (const file of ['bundle.js', 'fixture-font.ttf']) copyFileSync(join(shared, file), join(requested, file))
      return
    }
    const entry = join(shared, 'entry.mjs')
    writeFileSync(entry, scorebookBrowserEntry(options.root))
    options = { ...options, entry, outDir: shared }
  }
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker'], {
      stdio: ['pipe', 'inherit', 'inherit'],
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=256', RAYON_NUM_THREADS: '1' },
    })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`Browser fixture build exited ${code}`)))
    child.stdin.end(JSON.stringify(options))
  })
  if (shared) {
    mkdirSync(requested, { recursive: true })
    for (const file of ['bundle.js', 'fixture-font.ttf']) copyFileSync(join(shared, file), join(requested, file))
  }
}

if (process.argv[2] === '--worker') {
  try {
    let input = ''
    for await (const chunk of process.stdin) input += chunk
    const { root, entry, outDir, fixtures } = JSON.parse(input)
    const { build } = await import('vite')
    const { join } = await import('node:path')
    const { mkdirSync, readFileSync, writeFileSync, statSync, existsSync, copyFileSync } = await import('node:fs')
    const { execFileSync } = await import('node:child_process')
    const { browserTestFontAssets } = await import('./browser-test-font-assets.mjs')
    mkdirSync(outDir, { recursive: true })
    const fontDirectory = process.env.M3N_BROWSER_FIXTURE_FONT_DIR ?? outDir
    const textFile = join(fontDirectory, 'fixture-characters.txt'), fontFile = join(outDir, 'fixture-font.ttf')
    const sharedFont = join(fontDirectory, 'fixture-font.ttf'), metadata = join(fontDirectory, 'fixture-font.json')
    const text = ['tools/scorebook-notation.test.mjs', 'tools/online-scorebook-parity.test.mjs', 'src/lib/online-scorebook.ts']
      .map(file => readFileSync(join(root, file), 'utf8')).join('') + JSON.stringify(fixtures ?? {}) + '演唱作词作曲编音域：→演奏顺序：'
    writeFileSync(textFile, [...new Set(text)].join(''))
    const python = process.env.M3N_FONT_PYTHON || (existsSync(join(root, '.tmp/font-subset-env/bin/python')) ? join(root, '.tmp/font-subset-env/bin/python') : 'python3')
    const font = existsSync(metadata) ? JSON.parse(readFileSync(metadata, 'utf8')) : JSON.parse(execFileSync(python, [join(root, 'tools/prepare-browser-test-font.py'),
      join(root, 'tools/fonts/NotoSansCJKsc-Regular.otf'), textFile, sharedFont], { encoding: 'utf8' }))
    writeFileSync(metadata, JSON.stringify(font))
    if (sharedFont !== fontFile) copyFileSync(sharedFont, fontFile)
    font.bytes = statSync(fontFile).size
    const plugins = [browserTestFontAssets(root, { fontFile, ...font }).plugin]
    if (fixtures) plugins.push({ name: 'parity-fixtures', enforce: 'pre', resolveId(id) {
      if (id.endsWith('editorial-plan.json')) return '\0parity-plan'
      if (id === './samples' || id.endsWith('/samples') || id.endsWith('/samples.ts')) return '\0parity-samples'
    }, load(id) {
      if (id === '\0parity-plan') return `export default (globalThis.scorebookTestFixtures ?? ${JSON.stringify(fixtures)}).plan`
      if (id === '\0parity-samples') return `const { sources, files } = globalThis.scorebookTestFixtures ?? ${JSON.stringify(fixtures)};
        export const presetScores = files.map((sourcePath, index) => ({ slug: String(index), sourcePath }));
        export async function preparePresetScores() {};
        export async function loadPresetScore(slug) { return sources[Number(slug)] }`
    } })
    await build({ plugins, configFile: false, logLevel: 'error', define: { 'import.meta.url': JSON.stringify('http://scorebook.local/bundle.js') },
      build: { emptyOutDir: false, minify: false, outDir, lib: { entry, name: 'scorebook', formats: ['iife'], fileName: () => 'bundle.js' } } })
    process.exit(0)
  } catch (error) { console.error(error); process.exit(1) }
}
