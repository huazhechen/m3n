import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scorebookBrowserEntry } from './scorebook-browser-entry.mjs'
import { readerLayoutPlugin } from '../reader-layout-plugin.ts'

/** End the bundler process before launching a browser, releasing native caches too. */
export async function buildBrowserTestBundle(options) {
  const shared = process.env.M3N_BROWSER_FIXTURE_BUNDLE_DIR
  const requested = options.outDir
  if (shared) {
    mkdirSync(shared, { recursive: true })
    if (existsSync(join(shared, 'bundle.js'))) {
      mkdirSync(requested, { recursive: true })
      for (const file of ['bundle.js']) copyFileSync(join(shared, file), join(requested, file))
      return
    }
    const entry = join(shared, 'entry.mjs')
    writeFileSync(entry, scorebookBrowserEntry(options.root))
    options = { ...options, entry, outDir: shared }
  }
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker'], {
      stdio: ['pipe', 'inherit', 'inherit'],
    })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`Browser fixture build exited ${code}`)))
    child.stdin.end(JSON.stringify(options))
  })
  if (shared) {
    mkdirSync(requested, { recursive: true })
    for (const file of ['bundle.js']) copyFileSync(join(shared, file), join(requested, file))
  }
}

if (process.argv[2] === '--worker') {
  try {
    let input = ''
    for await (const chunk of process.stdin) input += chunk
    const { entry, outDir } = JSON.parse(input)
    const { build } = await import('vite')
    mkdirSync(outDir, { recursive: true })
    await build({ configFile: false, logLevel: 'error', plugins: [readerLayoutPlugin()], define: { 'import.meta.url': JSON.stringify('http://scorebook.local/bundle.js') },
      build: { emptyOutDir: false, minify: false, outDir, lib: { entry, name: 'scorebook', formats: ['iife'], fileName: () => 'bundle.js' } } })
    process.exit(0)
  } catch (error) { console.error(error); process.exit(1) }
}
