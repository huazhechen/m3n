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
    expect(button.width).toBeGreaterThanOrEqual(44)
    await page.screenshot({ path: info.outputPath(`guide-example-${width}.png`) })
  }
  await page.goto('/?doc=manual')
  await expect(page.locator('.document-example').first().locator('.control-transport')).toBeVisible()
})
