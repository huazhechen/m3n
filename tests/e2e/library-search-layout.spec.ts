import { expect, test } from '@playwright/test'

test('library search and sorting stay above group headings after scrolling and resizing', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:library-view', 'category')
    localStorage.setItem('m3n:local-scores', JSON.stringify(Array.from({ length: 40 }, (_, index) => ({
      id: `local-sticky-${index}`, source: `{title="置顶测试 ${String(index + 1).padStart(2, '0')}"}{4/4}\nN: 1 2 3 4 |||`,
      createdAt: '2026-12-01T00:00:00Z',
    }))))
  })
  await page.goto('/scores')
  const search = page.getByRole('searchbox', { name: '搜索乐谱', exact: true })
  const header = page.locator('.library-page-header')
  for (const width of [390, 1280, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await search.fill('置顶测试')
    await expect(page.locator('.is-local-card')).toHaveCount(40)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2))
    await expect.poll(async () => (await header.boundingBox())!.y).toBe(0)
    const navigation = (await header.locator('.top-nav').boundingBox())!
    const input = (await search.boundingBox())!
    const band = (await header.boundingBox())!
    expect(input.y).toBeGreaterThanOrEqual(navigation.y + navigation.height)
    expect(input.y + input.height).toBeLessThanOrEqual(band.y + band.height)
    const visibleHeading = page.locator('.library-group-heading').first()
    expect((await visibleHeading.boundingBox())!.y).toBeGreaterThanOrEqual(band.y + band.height)
    await page.screenshot({ path: info.outputPath(`library-sticky-${width}.png`) })
    await search.fill('置顶测试 01')
    await expect(page.locator('.is-local-card')).toHaveCount(1)
    await expect(search).toBeInViewport()
    await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).click()
    await expect(search).toHaveValue('置顶测试 01')
    await expect(page.locator('.is-local-card')).toHaveCount(1)
    // Restore grouped browsing before the next viewport audit.
    await page.evaluate(() => localStorage.setItem('m3n:library-view', 'category'))
    await page.reload()
  }
})
