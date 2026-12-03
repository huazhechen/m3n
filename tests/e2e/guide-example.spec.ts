import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test('guide examples play inline and share a persistent notation choice with the manual', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('m3n:playback-tone', 'synth'))
  await page.setViewportSize({ width: 320, height: 844 })
  const archiveRequests: string[] = []
  page.on('request', request => { if (/NotoSansSC|fontkit|score-fonts\.bin/.test(request.url())) archiveRequests.push(request.url()) })
  await page.goto('/editor/docs?doc=guide', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.doc-toc-toggle')
  const toggle = page.getByRole('button', { name: '目录', exact: true })
  const toggleBounds = (await toggle.boundingBox())!
  const icon = (await toggle.locator('svg').boundingBox())!
  expect(Math.abs(icon.x + icon.width / 2 - toggleBounds.x - toggleBounds.width / 2)).toBeLessThan(.5)
  expect(Math.abs(icon.y + icon.height / 2 - toggleBounds.y - toggleBounds.height / 2)).toBeLessThan(.5)
  await toggle.click()
  await expect(page.locator('#docs-toc')).toBeVisible()
  await toggle.click()
  const selector = page.getByRole('group', { name: '文档示例谱式', exact: true })
  const example = page.locator('.document-example').first()
  await example.scrollIntoViewIfNeeded()
  await waitForMount(page, '.document-example .score-paper svg')
  await expect(example.locator('.score-paper svg').first()).toBeVisible()
  await expect(example.locator('.control-transport')).toHaveCount(0)
  await expect(selector.getByRole('button', { name: '简谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const play = example.getByRole('button', { name: '播放', exact: true })
  expect(await play.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(23, 110, 110)')
  const score = (await example.locator('.score-renderer').boundingBox())!
  const button = (await play.boundingBox())!
  expect(button.x).toBeGreaterThanOrEqual(score.x)
  expect(button.x + button.width).toBeLessThanOrEqual(score.x + score.width + 1)
  await play.click()
  const pause = example.getByRole('button', { name: '暂停', exact: true })
  await expect(pause).toBeVisible()
  const source = await example.getByLabel('M3N source').textContent()
  await selector.getByRole('button', { name: '五线谱', exact: true }).click()
  const papers = page.locator('.document-example .score-paper')
  await expect.poll(() => papers.evaluateAll(elements => elements.length > 1 && elements.every(element => (element as HTMLElement).dataset.notation === 'staff')), { intervals: [20, 40, 80] }).toBe(true)
  await expect(example.locator('g.staff').first()).toBeAttached()
  expect(await example.getByLabel('M3N source').textContent()).toBe(source)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('link', { name: 'M3N 手册', exact: true }).first().click()
  await expect(page).toHaveURL(/doc=manual/)
  await expect(selector.getByRole('button', { name: '五线谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(example.locator('g.staff').first()).toBeAttached()
  await expect(example.locator('.control-transport')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('m3n:document-notation-mode'))).toBe('staff')
  expect(archiveRequests).toEqual([])
})
