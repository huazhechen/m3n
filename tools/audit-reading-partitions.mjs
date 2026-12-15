import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { chromium } from '@playwright/test'
import { chromiumLaunchOptions } from './lib/chromium-options.mjs'

const root = resolve(import.meta.dirname, '..')
const output = resolve(process.argv.find(value => value.startsWith('--output='))?.slice(9) ?? '.tmp/reading-partitions/report.json')
const directory = join(dirname(output), 'bundle'), origin = 'http://partition-audit.local'
mkdirSync(directory, { recursive: true })
writeFileSync(join(directory, 'entry.ts'), `export * from ${JSON.stringify(join(root, 'tools/reading-partition-layout.mjs'))};\n`)
execFileSync('npm', ['run', 'build:packages'], { cwd: root, stdio: 'inherit' })
execFileSync(process.execPath, [join(root, 'tools/build-numbered-audit-bundle.mjs'), directory], { cwd: root, stdio: 'inherit' })
const bundle = join(directory, 'bundle/bundle.js')
const report = { revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  rendererHash: createHash('sha256').update(readFileSync(bundle)).digest('hex'), complete: false, entries: [] }
const save = () => { writeFileSync(output + '.tmp', JSON.stringify(report, null, 2) + '\n'); renameSync(output + '.tmp', output) }
save()
const browser = await chromium.launch(chromiumLaunchOptions({ exposeGc: true }))
try {
  const page = await browser.newPage({ viewport: { width: 744, height: 1133 }, deviceScaleFactor: 2 })
  await page.route(`${origin}/**`, route => new URL(route.request().url()).pathname === '/'
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body></body></html>' })
    : route.fulfill({ path: bundle, contentType: 'application/javascript; charset=utf-8' }))
  await page.goto(origin)
  await page.addScriptTag({ url: origin + '/bundle.js' })
  await page.evaluate(() => m3n.initialize())
  report.browser = { chromium: browser.version(), viewport: page.viewportSize(), deviceScaleFactor: 2, systemCjk: false }
  const count = await page.evaluate(() => m3n.fixtureCount)
  for (let fixture = 0; fixture < count; fixture++) for (const notation of ['numbered', 'staff']) for (const compact of [false, true]) for (const width of [540, 640]) {
    const result = await page.evaluate(args => m3n.inspect(...args), [fixture, notation, compact, width])
    report.entries.push(result); save()
    console.log(`${report.entries.length}/${count * 8} ${result.fixture}/${notation}/${compact ? 'compact' : 'comfortable'}/${width}: gain=${result.costGain}`)
    await page.evaluate(() => { if (typeof gc === 'function') gc() })
  }
  report.complete = true; save()
} finally { await browser.close() }
