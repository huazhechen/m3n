import { chromiumLaunchOptions } from './lib/chromium-options.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { buildBrowserTestBundle } from './lib/browser-test-bundle.mjs'
import { chromium } from '@playwright/test'
import { browserTestFontAssets } from './lib/browser-test-font-assets.mjs'

test('both notations reorder a chapter around a solo-only work with identical bounded and exhaustive PDFs', async () => {
  const root = resolve(import.meta.dirname, '..'), temp = mkdtempSync(join(tmpdir(), 'm3n-reordered-book-'))
  const files = ['first.m3n', 'solo-fixture.m3n', 'second.m3n']
  const sources = ['{title="测试一"}{key=C}{4/4}\nN: 1 2 3 4 | 5 6 7^ |||', '{title="独占曲目"}{key=C}{4/4}\nN: 1 2 3 4 |||', '{title="测试二"}{key=C}{4/4}\nN: 1d 2 3 4 | 5 6 7^ |||']
  const plan = { title: '测试谱集', page: { width: 794, height: 1123 }, contents: { rowHeightEm: 1.25 },
    sections: [{ id: 'basics', title: '基础练习曲', reorderForSharing: true }],
    entries: files.map((file, index) => ({ id: String(index), file, title: ['测试一', '独占曲目', '测试二'][index],
      section: 'basics', sharePage: index !== 1 })) }
  const fontAssets = browserTestFontAssets(root, { fontFile: join(temp, 'bundle/fixture-font.ttf') })
  let browser
  try {
    const entry = join(temp, 'entry.mjs')
    writeFileSync(entry, `export {buildOnlineScorebook} from ${JSON.stringify(join(root, 'src/lib/online-scorebook.ts'))};`)
    await buildBrowserTestBundle({ root, entry, outDir: join(temp, 'bundle'), fixtures: { plan, sources, files } })
    browser = await chromium.launch(chromiumLaunchOptions())
    const page = await browser.newPage()
    await page.route('**/*', async route => await fontAssets.fulfill(route) ? undefined
      : new URL(route.request().url()).pathname === '/bundle.js'
        ? route.fulfill({ path: join(temp, 'bundle/bundle.js'), contentType: 'application/javascript; charset=utf-8' })
        : route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' }))
    await page.goto('http://scorebook.local/')
    await page.evaluate(fixtures => { window.scorebookTestFixtures = fixtures }, { plan, sources, files })
    await page.addScriptTag({ url: 'http://scorebook.local/bundle.js' })
    for (const notationMode of ['movable', 'staff']) {
      const result = await page.evaluate(async notationMode => {
        const build = options => window.scorebook.buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode, ...options })
        const summary = book => ({ groups: book.measurementTimings.groups, sharedPages: book.sharedPages,
          pages: book.pages.map(svg => svg.outerHTML),
          order: book.pages.slice(2).flatMap(svg => [...svg.querySelectorAll(':scope > svg')].map(score => score.dataset.scoreSlug)) })
        const full = summary(await build({ pruneSearch: false }))
        const pruned = summary(await build({ pruneSearch: true }))
        return { full, pruned }
      }, notationMode)
      assert.deepEqual(result.pruned, result.full, notationMode + ' must preserve final SVG pages and groups')
      assert.equal(result.full.sharedPages, 1)
      assert.deepEqual(result.full.order, ['0', '2', '1'])
      assert.deepEqual(result.full.groups.map(group => group.files), [[files[0], files[2]], [files[1]]])
      assert(result.full.groups[0].width >= 540 && result.full.groups[0].width <= 640 && result.full.groups[0].width % 5 === 0)
    }
  } finally { await browser?.close(); rmSync(temp, { recursive: true, force: true }) }
})

test('automatic reader width paints the same SVG as a fresh render at the selected width', async () => {
  const root = resolve(import.meta.dirname, '..'), temp = mkdtempSync(join(tmpdir(), 'm3n-reader-parity-'))
  const assets = browserTestFontAssets(root, { fontFile: join(temp, 'bundle/fixture-font.ttf') })
  let browser
  try {
    const entry = join(temp, 'entry.mjs')
    writeFileSync(entry, `export { renderScoreInto } from ${JSON.stringify(join(root, 'src/lib/render-score.ts'))};
      export { parseM3NDocument } from '@m3n/notation';`)
    await buildBrowserTestBundle({ root, entry, outDir: join(temp, 'bundle') })
    browser = await chromium.launch(chromiumLaunchOptions())
    const page = await browser.newPage()
    await page.route('**/*', async route => await assets.fulfill(route) ? undefined
      : new URL(route.request().url()).pathname === '/bundle.js'
        ? route.fulfill({ path: join(temp, 'bundle/bundle.js'), contentType: 'application/javascript; charset=utf-8' })
        : route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' }))
    await page.goto('http://scorebook.local/')
    await page.addScriptTag({ url: 'http://scorebook.local/bundle.js' })
    for (const notationMode of ['movable', 'staff']) {
      const result = await page.evaluate(async notationMode => {
        const { parseM3NDocument, renderScoreInto } = window.scorebook
        const source = '{title="测试一"}{key=C}{4/4}\nN: {lg}1 {cresc}2 3{/lg} 4{/cresc} | 5 6 7^ |||\nL: 春 café l’été 风 | é lè-ve'
        const settings = { paged: true, notationMode, measureNumbers: true, transpose: 2, tempoScale: 1.25 }
        const selected = document.createElement('div'), fixed = document.createElement('div')
        document.body.append(selected, fixed)
        try {
          const { width } = await renderScoreInto(selected, { ...settings, scoreDocument: parseM3NDocument(source), autoWidth: true })
          await renderScoreInto(fixed, { ...settings, scoreDocument: parseM3NDocument(source), width })
          return { width, identical: selected.innerHTML === fixed.innerHTML, pages: selected.querySelectorAll('svg').length }
        } finally { selected.remove(); fixed.remove() }
      }, notationMode)
      assert(result.identical, notationMode + ' must preserve the selected SVG')
      assert(result.pages > 0)
      assert(result.width >= 540 && result.width <= 720)
    }
  } finally { await browser?.close(); rmSync(temp, { recursive: true, force: true }) }
})
