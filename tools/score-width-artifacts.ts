import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { widthMinimum, widthMaximum } from '@m3n/numbered-notation/layout'
import { widthCacheVersion } from './width-cache-version.ts'

export type WidthRecord = { version: string; entries: Record<string, { sourceSha256: string; widths: Record<'movable' | 'fixed' | 'staff', { key: string; width: number }> }> }
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const root = resolve(import.meta.dirname, '..')
const recordPath = join(root, 'config/score-widths.json')
const sources = () => ['scores', 'works', 'examples'].flatMap(scope => readdirSync(join(root, 'src', scope), { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.m3n')).map(file => `src/${scope}/${file.replaceAll('\\', '/')}`)).sort()
const validWidth = (width: unknown) => typeof width === 'number' && Number.isInteger(width) && width >= widthMinimum && width <= widthMaximum && (width - widthMinimum) % 6 === 0
const read = (file: string) => readFileSync(join(root, file), 'utf8')

export function readWidthRecord(): WidthRecord | undefined {
  try { return JSON.parse(readFileSync(recordPath, 'utf8')) } catch { return undefined }
}
function validEntry(entry: WidthRecord['entries'][string] | undefined) {
  return entry && (['movable', 'fixed', 'staff'] as const).every(mode => {
    const value = entry.widths?.[mode]
    return value && /^[a-f0-9]{64}$/.test(value.key) && validWidth(value.width)
  })
}

/** Builds validate only; expensive searches belong to prepare:scores. */
export function checkScoreWidths() {
  const record = readWidthRecord(), files = sources()
  assert(record && record.version === widthCacheVersion(root), '最优宽度依赖已变化，请运行 npm run prepare:scores。')
  assert.deepEqual(Object.keys(record.entries).sort(), files, '最优宽度曲目列表已变化，请运行 npm run prepare:scores。')
  for (const file of files) assert(validEntry(record.entries[file]) && record.entries[file].sourceSha256 === hash(read(file)), `最优宽度过期：${file}，请运行 npm run prepare:scores。`)
  return record
}

export async function prepareScoreWidths() {
  const version = widthCacheVersion(root), previous = readWidthRecord(), files = sources()
  let checkpoint: WidthRecord | undefined
  try { checkpoint = JSON.parse(readFileSync(join(root, '.tmp/score-widths/checkpoint.json'), 'utf8')) } catch { /* No interrupted run. */ }
  const entries: WidthRecord['entries'] = {}
  const pending = files.filter(file => {
    const cached = checkpoint?.version === version ? checkpoint : previous
    const entry = cached?.entries?.[file]
    if (cached?.version === version && validEntry(entry) && entry!.sourceSha256 === hash(read(file))) { entries[file] = entry!; return false }
    return true
  })
  if (pending.length) {
    const directory = join(root, '.tmp/score-widths')
    mkdirSync(directory, { recursive: true })
    const checkpoint = join(directory, 'checkpoint.json')
    // Exit the compiler and bundler before starting the browser.
    execFileSync(process.execPath, ['tools/build-packages.mjs'], { cwd: root, stdio: 'inherit' })
    writeFileSync(join(directory, 'entry.ts'), `export * from ${JSON.stringify(join(root, 'tools/score-width-generation.ts'))};\n`)
    execFileSync(process.execPath, ['tools/build-numbered-audit-bundle.mjs', directory, '--external-fonts'], { cwd: root, stdio: 'inherit' })
    const { chromium } = await import('@playwright/test')
    const { chromiumLaunchOptions } = await import('./lib/chromium-options.mjs')
    const browser = await chromium.launch(chromiumLaunchOptions({ heapMb: 192, lowMemory: true, exposeGc: true }))
    try {
      const manifest = JSON.parse(read('packages/numbered-notation/src/font-assets/manifest.json')) as { fonts: Array<{ file: string; characters: string; weight: number; style: string; scope?: string }> }
      const fontDirectory = join(root, 'packages/numbered-notation/src/font-assets')
      // New contexts bound per-document measurement graphs and native font caches.
      for (let index = 0; index < pending.length; index += 12) {
        const context = await browser.newContext()
        const page = await context.newPage()
        await page.route('http://numbered-audit.local/**', route => {
          const path = new URL(route.request().url()).pathname
          if (path === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><body></body>' })
          if (path === '/bundle.js') return route.fulfill({ contentType: 'application/javascript; charset=utf-8', path: join(directory, 'bundle/bundle.js') })
          if (path.startsWith('/audit-assets/')) return route.fulfill({ path: join(directory, 'bundle', path.slice(1)), contentType: path.endsWith('.woff2') ? 'font/woff2' : 'font/ttf' })
          return route.abort()
        })
        await page.goto('http://numbered-audit.local/')
        await page.addScriptTag({ url: 'http://numbered-audit.local/bundle.js' })
        await page.evaluate(async fonts => {
          // Generation has no interactive input or UI to paint between candidates.
          ;(globalThis as any).requestIdleCallback = (callback: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void) => { queueMicrotask(() => callback({ didTimeout: false, timeRemaining: () => 50 })); return 0 }
          await (globalThis as any).m3n.initialize(fonts.map(font => ({ ...font, data: new Uint8Array(font.data) })))
        }, manifest.fonts.map(font => ({ ...font, url: '', data: [...readFileSync(join(fontDirectory, font.file as string))] })))
        for (const file of pending.slice(index, index + 12)) {
          const source = read(file), fontScope = file.startsWith('src/scores/') ? 'library' : file.startsWith('src/works/') ? 'works' : 'examples'
          const result = await page.evaluate(async ({ source, fontScope }) => (globalThis as any).m3n.generate(source, fontScope), { source, fontScope })
          const widths = Object.fromEntries(Object.entries(result as Record<string, { key: string; width: number }>).map(([mode, value]) => [mode, { key: hash(value.key), width: value.width }])) as WidthRecord['entries'][string]['widths']
          entries[file] = { sourceSha256: hash(source), widths }
          writeFileSync(checkpoint, JSON.stringify({ version, entries }))
          console.log(`Prepared widths ${Object.keys(entries).length}/${files.length}: ${file}`)
          await page.evaluate(() => (globalThis as any).gc?.())
        }
        await context.close()
      }
    } finally { await browser.close() }
  }
  assert.equal(widthCacheVersion(root), version, '选宽依赖在生成期间变化，请重新运行。')
  for (const file of files) assert.equal(hash(read(file)), entries[file].sourceSha256, `乐谱在生成期间变化：${file}`)
  const output = JSON.stringify({ version, entries: Object.fromEntries(files.map(file => [file, entries[file]])) }, null, 2) + '\n'
  if (!existsSync(recordPath) || readFileSync(recordPath, 'utf8') !== output) { writeFileSync(recordPath + '.tmp', output); renameSync(recordPath + '.tmp', recordPath) }
}

/** Scope filtering keeps unlisted works out of the public library resource. */
export function publishedScoreWidths(scope: 'scores' | 'works', sourceFiles: string[]) {
  const record = readWidthRecord()
  if (!record || !sourceFiles.length || record.version !== widthCacheVersion(root)) return undefined
  const entries: Array<[string, number]> = []
  for (const file of sourceFiles) {
    const entry = record.entries[`src/${scope}/${file}`]
    // Fixture projects and development edits use runtime search until generated.
    if (!validEntry(entry)) return undefined
    for (const value of Object.values(entry.widths)) entries.push([value.key, value.width])
  }
  return JSON.stringify({ version: record.version, entries })
}
