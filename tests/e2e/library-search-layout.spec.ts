import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test.use({ hasTouch: true, isMobile: true })

test('touch library keeps sticky search aligned', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:library-view', 'category')
    localStorage.setItem('m3n:local-scores', JSON.stringify(Array.from({ length: 40 }, (_, index) => ({
      id: `local-sticky-${index}`, source: `{title="置顶测试 ${String(index + 1).padStart(2, '0')}"}{4/4}\nN: 1 2 3 4 |||`,
      createdAt: '2026-12-01T00:00:00Z',
    }))))
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.library-toolbar')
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
    const sort = (await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).boundingBox())!
    expect(title.width).toBeGreaterThan(20)
    expect(title.height).toBeGreaterThan(20)
    expect(Math.abs(title.x - toolbar.x)).toBeLessThan(1)
    expect(Math.abs(input.x + input.width + 8 - sort.x)).toBeLessThan(1)
    expect(title.x + title.width <= actions.x || title.y + title.height <= actions.y).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(Math.abs(actions.x + actions.width - toolbar.x - toolbar.width)).toBeLessThan(1)
    expect(input.y).toBeGreaterThanOrEqual(navigation.y + navigation.height)
    expect(input.y + input.height).toBeLessThanOrEqual(band.y + band.height)
    const visibleHeading = page.locator('.library-group-heading').first()
    expect((await visibleHeading.boundingBox())!.y).toBeGreaterThanOrEqual(band.y + band.height)
    await search.fill('置顶测试 01')
    await expect(page.locator('.is-local-card')).toHaveCount(1)
    await expect(search).toBeInViewport()
    if (width === 1280) {
      await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).click()
      await expect(search).toHaveValue('置顶测试 01')
      await expect(page.locator('.is-local-card')).toHaveCount(1)
    }
    await header.getByRole('button', { name: '更多', exact: true }).click()
    const dropdown = header.locator('.tools-dropdown')
    expect(await dropdown.getByRole('link').allTextContents()).toEqual(['音阶', '节拍器', '制谱'])
    await expect(dropdown.getByRole('link', { name: '音阶', exact: true })).toBeVisible()
    await expect(dropdown.getByRole('link', { name: '节拍器', exact: true })).toBeVisible()
    const bounds = (await dropdown.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect(bounds.y).toBeGreaterThanOrEqual(navigation.y + navigation.height)
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveCount(0)
  }
  for (const [label, path] of [['音阶', 'scales'], ['节拍器', 'metronome']]) {
    await header.getByRole('button', { name: '更多', exact: true }).click()
    await header.getByRole('link', { name: label, exact: true }).click()
    await expect(page).toHaveURL(`/tools/${path}`)
    await expect(page.locator('.tools-page')).toBeVisible()
    await page.goBack()
    await expect(header).toBeVisible()
    await expect(header.locator('.tools-dropdown')).toHaveCount(0)
  }
})

test('legacy library path falls back to the root and editor owns the documentation menu', async ({ page }) => {
  await page.goto('/scores')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: '乐谱库', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('link', { name: '制谱', exact: true }).click()
  await expect(page).toHaveURL('/editor')
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const menu = page.locator('.tools-dropdown')
  expect(await menu.getByRole('link').allTextContents()).toEqual(['手册', '指南', '回到主页'])
  await menu.getByRole('link', { name: '手册', exact: true }).click()
  await expect(page).toHaveURL('/editor/docs?doc=manual')
  await expect(page.locator('.book-layout')).toBeVisible()
  await page.locator('.brand-mark').click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: '乐谱库', exact: true })).toBeVisible()
})
