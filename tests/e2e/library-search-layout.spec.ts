import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test('library retries a failed package and keeps search sticky after resizing', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:library-view', 'category')
    localStorage.setItem('m3n:local-scores', JSON.stringify(Array.from({ length: 40 }, (_, index) => ({
      id: `local-sticky-${index}`, source: `{title="置顶测试 ${String(index + 1).padStart(2, '0')}"}{4/4}\nN: 1 2 3 4 |||`,
      createdAt: '2026-12-01T00:00:00Z',
    }))))
  })
  let sources = 0, fonts = 0
  page.on('request', request => { if (request.url().endsWith('-score-fonts.bin.gz')) fonts++ })
  await page.route('**/*-scores.json.gz', async route => {
    sources++
    if (sources === 1) await route.fulfill({ status: 503, body: 'Unavailable' })
    else await route.continue()
  })
  await page.goto('/scores', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, 'button[aria-label="加载失败，点击重试"]')
  await page.getByRole('button', { name: '加载失败，点击重试' }).click()
  await expect(page.getByRole('button', { name: '导出全量谱集' })).toBeEnabled()
  expect(sources).toBe(2)
  expect(fonts).toBe(0)
  const search = page.getByRole('searchbox', { name: '搜索乐谱', exact: true })
  const header = page.locator('.library-page-header')
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await search.fill('置顶测试')
    await expect(page.locator('.is-local-card')).toHaveCount(40)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2))
    await expect.poll(async () => (await header.boundingBox())!.y).toBe(0)
    const navigation = (await header.locator('.top-nav').boundingBox())!
    const input = (await search.boundingBox())!
    const band = (await header.boundingBox())!
    const title = (await header.getByRole('heading', { name: '乐谱库', exact: true }).boundingBox())!
    const toolbar = (await header.locator('.library-toolbar').boundingBox())!
    const actions = (await header.locator('.library-search-actions').boundingBox())!
    expect(title.width).toBeGreaterThan(20)
    expect(Math.abs(actions.x + actions.width - toolbar.x - toolbar.width)).toBeLessThan(1)
    expect(input.y).toBeGreaterThanOrEqual(navigation.y + navigation.height)
    expect(input.y + input.height).toBeLessThanOrEqual(band.y + band.height)
    const visibleHeading = page.locator('.library-group-heading').first()
    expect((await visibleHeading.boundingBox())!.y).toBeGreaterThanOrEqual(band.y + band.height)
    await search.fill('置顶测试 01')
    await expect(page.locator('.is-local-card')).toHaveCount(1)
    await expect(search).toBeInViewport()
    await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).click()
    await expect(search).toHaveValue('置顶测试 01')
    await expect(page.locator('.is-local-card')).toHaveCount(1)
    // Restore grouped browsing through the same control without reloading the catalog.
    await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).click()
  }
})

test.describe('tablet library', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('keeps the title visible and the search controls aligned right on touch screens', async ({ page }) => {
    await page.goto('/scores', { waitUntil: 'domcontentloaded' })
    await waitForMount(page, '.library-toolbar')
    for (const width of [1180, 320]) {
      await page.setViewportSize({ width, height: 820 })
      const header = page.locator('.library-page-header')
      const title = (await header.getByRole('heading', { name: '乐谱库', exact: true }).boundingBox())!
      const toolbar = (await header.locator('.library-toolbar').boundingBox())!
      const actions = (await header.locator('.library-search-actions').boundingBox())!
      const search = (await page.getByRole('searchbox', { name: '搜索乐谱', exact: true }).boundingBox())!
      const sort = (await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).boundingBox())!
      expect(title.width).toBeGreaterThan(20)
      expect(title.height).toBeGreaterThan(20)
      expect(Math.abs(title.x - toolbar.x)).toBeLessThan(1)
      expect(Math.abs(actions.x + actions.width - toolbar.x - toolbar.width)).toBeLessThan(1)
      expect(Math.abs(search.x + search.width + 8 - sort.x)).toBeLessThan(1)
      expect(title.x + title.width <= actions.x || title.y + title.height <= actions.y).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })
})

test('category and alphabetical views put favorites first without duplicate cards', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:library-view', 'category')
    localStorage.setItem('m3n:score-favorites', JSON.stringify(['local:favorite-check']))
    localStorage.setItem('m3n:local-scores', JSON.stringify([
      { id: 'favorite-check', source: '{title="收藏测试甲"}{4/4}\nN: 1 2 3 4 |||', createdAt: '2026-12-01' },
      { id: 'ordinary-check', source: '{title="收藏测试乙"}{4/4}\nN: 1 2 3 4 |||', createdAt: '2026-12-01' },
    ]))
  })
  await page.goto('/scores', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.library-toolbar')
  await page.getByRole('searchbox', { name: '搜索乐谱', exact: true }).fill('收藏测试')
  const groups = page.locator('.library-group')
  const favorite = page.locator('.library-group[data-library-initial="★"]')
  const toggle = page.getByRole('button', { name: '收藏《收藏测试甲》', exact: true })
  for (const view of ['音乐类型', '首字母']) {
    await expect(page.getByRole('status', { name: '当前排序方式' })).toHaveText(view)
    await expect(groups.first().getByRole('heading', { level: 2 })).toHaveText('收藏')
    await expect(favorite.getByRole('heading', { name: '收藏测试甲', exact: true })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: '收藏测试甲', exact: true })).toHaveCount(1)
    await expect(page.locator('.is-local-card')).toHaveCount(2)
    await toggle.click()
    await expect(favorite).toHaveCount(0)
    await expect(groups.first().getByRole('heading', { level: 2 })).toHaveText('本地作品')
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await toggle.click()
    await expect(favorite).toHaveCount(1)
    await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).click()
  }
})
