import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Resource integration only: compare shipped metadata, without freezing any
// song content or using songs as notation regression fixtures.
const record = JSON.parse(readFileSync('config/score-widths.json', 'utf8'))
for (const mode of ['movable', 'fixed', 'staff']) {
  test(`library defaults use published ${mode} width without running search`, async ({ page, request }) => {
    const catalog = await (await request.get('/score-catalog.json')).json()
    const score = catalog.scores[0]
    expect(catalog.bundles.widths.url).toBeTruthy()
    await page.addInitScript(mode => {
      localStorage.clear()
      localStorage.setItem('m3n:notation-mode', mode)
      const idle = window.requestIdleCallback.bind(window)
      ;(window as any).__widthIdleCalls = 0
      window.requestIdleCallback = (callback, options) => {
        ;(window as any).__widthIdleCalls++
        return idle(callback, options)
      }
    }, mode)
    await page.goto(`/scores/${score.slug}`)
    const paper = page.locator('[data-selected-width]').first()
    await expect(paper).toHaveAttribute('data-selected-width', String(record.entries[`src/scores/${score.sourcePath}`].widths[mode].width))
    expect(await page.evaluate(() => (window as any).__widthIdleCalls)).toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('m3n:optimal-widths:v1'))).toBeNull()
  })
}

test('an unavailable width resource falls back to a completed runtime search', async ({ page, request }) => {
  const catalog = await (await request.get('/score-catalog.json')).json()
  const score = catalog.scores[0]
  await page.addInitScript(() => localStorage.clear())
  await page.route('**/*-score-widths.json', route => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto(`/scores/${score.slug}`)
  await expect(page.locator('[data-selected-width]').first()).toHaveAttribute('data-selected-width', String(record.entries[`src/scores/${score.sourcePath}`].widths.movable.width))
  expect(await page.evaluate(() => localStorage.getItem('m3n:optimal-widths:v1'))).not.toBeNull()
})

test('independent works use their separate generated width resource', async ({ page, request }) => {
  const works = await (await request.get('/works-catalog.json')).json()
  const work = works[0]
  expect(work.widthsUrl).toBeTruthy()
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('m3n:notation-mode', 'staff') })
  await page.goto(`/works/${work.slug}`)
  await expect(page.locator('[data-selected-width]').first()).toHaveAttribute('data-selected-width', String(record.entries[`src/works/${work.sourcePath}`].widths.staff.width))
  expect(await page.evaluate(() => localStorage.getItem('m3n:optimal-widths:v1'))).toBeNull()
})
