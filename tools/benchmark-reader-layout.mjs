// Manual catalog audit. Keep real scores out of functional test fixtures.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { chromiumLaunchOptions } from './lib/chromium-options.mjs'
import { sourceFiles } from './score-artifacts.mjs'

const args = process.argv.slice(2)
const online = args.includes('--online')
const filter = args.find(arg => arg !== '--online')
const files = sourceFiles().filter(file => !filter || file.includes(filter))
if (!files.length) throw new Error('No matching scores')
mkdirSync('.tmp', { recursive: true })
const directory = mkdtempSync(resolve('.tmp/reader-benchmark-'))
let browser
try {
  writeFileSync(join(directory, 'entry.ts'), `
    import { analyzeM3N } from '@m3n/notation'
    import { scoreContinuousReadingLayout } from '@m3n/numbered-notation/layout'
    import { renderScoreInto } from '../../src/lib/render-score'
    export async function run({ source, notationMode, compactLayout, paged }) {
      const host = document.querySelector('main')
      host.replaceChildren()
      const start = performance.now()
      const { score } = analyzeM3N(source)
      const { width } = await renderScoreInto(host, {
        scoreDocument: score, notationMode, compactLayout, paged, autoWidth: paged,
        width: paged ? undefined : scoreContinuousReadingLayout(compactLayout).width,
        sheetClass: 'score-page-sheet', measureNumbers: true,
      })
      const mounted = performance.now() - start
      host.getBoundingClientRect()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return { elapsed: performance.now() - start, mounted, width, pages: host.querySelectorAll('svg').length,
        rows: host.querySelectorAll('g.system').length }
    }
  `)
  execFileSync(process.execPath, ['tools/build-numbered-audit-bundle.mjs', directory, '--minify', ...(online ? ['--online'] : [])])
  browser = await chromium.launch(chromiumLaunchOptions({ exposeGc: true }))
  const page = await browser.newPage({ viewport: { width: 744, height: 1133 }, deviceScaleFactor: 2 })
  const origin = 'http://localhost/reader-benchmark'
  await page.route(origin, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><main></main></body>' }))
  await page.goto(origin)
  await page.addScriptTag({ path: join(directory, 'bundle/bundle.js') })
  const deadline = 450
  let missed = 0
  for (const paged of [true, false]) for (const notationMode of ['movable', 'staff', 'fixed']) for (const compactLayout of [false, true]) {
    const times = []
    for (const file of files) {
      const settings = { notationMode, compactLayout, paged, online }
      const measurement = await page.evaluate(async options => {
        globalThis.gc?.()
        return globalThis.m3n.run(options)
      }, { source: readFileSync(file, 'utf8'), ...settings })
      times.push(measurement.elapsed)
      console.log(JSON.stringify({ file, ...settings, ...measurement }))
    }
    times.sort((a, b) => a - b)
    const over = times.filter(value => value >= deadline).length
    missed += over
    console.error({ notationMode, compactLayout, paged, total: times.length, over,
      median: Math.round(times[Math.floor(times.length / 2)]), max: Math.ceil(times.at(-1)) })
  }
  if (missed) process.exitCode = 1
} finally {
  await browser?.close()
  rmSync(directory, { recursive: true, force: true })
}
