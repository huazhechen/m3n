import { expect, test } from '@playwright/test'

test('guide examples use one filled playback button while the manual keeps its controls', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('m3n:playback-tone', 'synth'))
  await page.goto('/?doc=guide')
  await expect(page.getByRole('heading', { name: '阅读与导出', exact: true })).toHaveCount(0)
  const example = page.locator('.document-example').first()
  await example.scrollIntoViewIfNeeded()
  await expect(example.locator('.score-paper svg').first()).toBeVisible()
  await expect(example.locator('.control-transport')).toHaveCount(0)
  const play = example.getByRole('button', { name: '播放', exact: true })
  await expect(play).toBeVisible()
  expect(await play.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(23, 110, 110)')
  await play.click()
  const pause = example.getByRole('button', { name: '暂停', exact: true })
  await expect(pause).toBeVisible()
  await expect.poll(() => example.locator('.score-paper .is-playing').count()).toBeGreaterThan(0)
  await pause.click()
  await expect(play).toBeVisible()
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await example.scrollIntoViewIfNeeded()
    const score = (await example.locator('.score-renderer').boundingBox())!
    const button = (await play.boundingBox())!
    expect(button.x).toBeGreaterThanOrEqual(score.x)
    expect(button.x + button.width).toBeLessThanOrEqual(score.x + score.width + 1)
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    expect(button.width).toBe(touch ? 44 : 32)
    await page.screenshot({ path: info.outputPath(`guide-example-${width}.png`) })
  }
  await page.goto('/?doc=manual')
  await expect(page.locator('.document-example').first().locator('.control-transport')).toBeVisible()
})


test('one notation choice updates all document examples and persists across guide and manual', async ({ page }, info) => {
  await page.goto('/?doc=guide')
  const selector = page.getByRole('group', { name: '文档示例谱式', exact: true })
  const papers = page.locator('.document-example .score-paper')
  await expect(selector.getByRole('button', { name: '简谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(papers.first().locator('svg').first()).toBeAttached()
  const source = await page.locator('.document-example').first().getByLabel('M3N source').textContent()
  await selector.getByRole('button', { name: '五线谱', exact: true }).click()
  await expect.poll(() => papers.evaluateAll(elements => elements.length > 1 && elements.every(element => (element as HTMLElement).dataset.notation === 'staff'))).toBe(true)
  await expect(papers.first().locator('g.staff').first()).toBeAttached()
  expect(await page.locator('.document-example').first().getByLabel('M3N source').textContent()).toBe(source)
  await page.getByRole('link', { name: 'M3N 手册', exact: true }).first().click()
  await expect(page).toHaveURL(/doc=manual/)
  await expect(selector.getByRole('button', { name: '五线谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(papers.first().locator('g.staff').first()).toBeAttached()
  await page.reload()
  await expect(selector.getByRole('button', { name: '五线谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(papers.first().locator('g.staff').first()).toBeAttached()
  await selector.getByRole('button', { name: '简谱', exact: true }).click()
  await expect.poll(() => papers.evaluateAll(elements => elements.length > 1 && elements.every(element => (element as HTMLElement).dataset.notation === 'numbered'))).toBe(true)
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await selector.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const heading = (await page.locator('.document-title-row h1').boundingBox())!
    const buttons = (await selector.boundingBox())!
    expect(buttons.x >= heading.x + heading.width || buttons.y >= heading.y + heading.height).toBe(true)
    await page.screenshot({ path: info.outputPath(`document-notation-${width}.png`) })
  }
})
