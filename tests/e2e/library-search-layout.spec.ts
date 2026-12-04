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
    await expect(header.locator('.top-nav').getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
    const toolbar = (await header.locator('.library-toolbar').boundingBox())!
    const actions = (await header.locator('.library-search-actions').boundingBox())!
    const sort = (await page.getByRole('button', { name: '切换曲库展示方式', exact: true }).boundingBox())!
    expect(Math.abs(input.x - toolbar.x)).toBeLessThan(1)
    expect(Math.abs(input.x + input.width + 8 - sort.x)).toBeLessThan(1)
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
    await waitForMount(page, '.tools-page')
    await expect(page.locator('.tools-page')).toBeVisible()
    await page.goBack()
    await expect(header).toBeVisible()
    await expect(header.locator('.tools-dropdown')).toHaveCount(0)
  }
})

test('legacy library path falls back to the root and editor owns the documentation menu', async ({ page }) => {
  for (const path of ['/scores', '/scores/local-retired', '/unknown-score', '/unknown/nested']) {
    await page.goto(path)
    await expect(page).toHaveURL('/')
  }
  await expect(page.getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('link', { name: '制谱', exact: true }).click()
  await expect(page).toHaveURL('/editor')
  await waitForMount(page, '.editor-container')
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const menu = page.getByRole('dialog', { name: '更多选项', exact: true })
  expect(await menu.getByRole('link').allTextContents()).toEqual(['指南', '手册', '回到主页'])
  await menu.getByRole('link', { name: '手册', exact: true }).click()
  await expect(page).toHaveURL('/editor/docs?doc=manual')
  await waitForMount(page, '.book-layout')
  await expect(page.locator('.book-layout')).toBeVisible()
  await page.locator('.brand-mark').click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
})

test('navigation shows the destination loading page while its module is pending', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:local-scores', JSON.stringify([{
      id: 'local-navigation', source: '{title="跳转测试"}{4/4}\nN: 1 2 3 4 |||', createdAt: '2026-01-01',
    }]))
  })
  await page.goto('/')
  const destinations = [
    { module: 'HarmonicaScalesPage', label: '音阶', path: '/tools/scales', ready: '.tools-page' },
    { module: 'ScoreReaderPage', label: '跳转测试，查看乐谱', path: '/local-navigation', ready: '.score-paper svg' },
    { module: 'EditorPage', label: '制谱', path: '/editor', ready: '.editor-container' },
    { module: 'DocumentationPage', label: '手册', path: '/editor/docs?doc=manual', ready: '.book-layout' },
  ]
  for (const destination of destinations) {
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const pattern = new RegExp('/assets/' + destination.module + '-[^/]+\\.js$')
    const reader = destination.module === 'ScoreReaderPage'
    const brand = page.getByRole('link', { name: '谱间', exact: true }).and(page.locator('.brand-mark'))
    const more = page.locator('.top-nav').getByRole('button', { name: '更多', exact: true })
    const menuCount = destination.path.startsWith('/tools/') ? 0 : 1
    let loadingLogo
    await page.route(pattern, async route => { await held; await route.continue() })
    try {
      if (!reader) await page.getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('link', { name: destination.label, exact: true }).click()
      await expect(page).toHaveURL(destination.path)
      await expect(page.getByRole('status').filter({ hasText: '正在加载页面…' })).toBeVisible()
      await expect(brand).toHaveText('谱间')
      await expect(more).toHaveCount(menuCount)
      loadingLogo = await brand.locator('img').boundingBox()
    } finally { release() }
    await waitForMount(page, destination.ready)
    await expect(page.locator(destination.ready).first()).toBeVisible()
    await expect(more).toHaveCount(menuCount)
    expect(await brand.locator('img').boundingBox()).toEqual(loadingLogo)
    await page.unroute(pattern)
    if (destination.module !== 'EditorPage') {
      await page.goto('/')
      await waitForMount(page, '.library-toolbar')
      await expect(page.getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
    }
  }
})

test('the loading library shows the final title and logo position', async ({ page }) => {
  await page.goto('/tools/metronome')
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/assets\/ScoresPage-[^/]+\.js$/, async route => { await held; await route.continue() })
  const header = page.locator('.library-page-header')
  const title = header.getByRole('heading', { name: '谱间', exact: true })
  const logo = header.locator('.brand-mark img')
  let loadingLogo
  try {
    await page.locator('.brand-mark').click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('status').filter({ hasText: '正在加载页面…' })).toBeVisible()
    await expect(title).toBeVisible()
    await expect(header.getByRole('button', { name: '更多', exact: true })).toBeVisible()
    loadingLogo = await logo.boundingBox()
  } finally { release() }
  await waitForMount(page, '.library-toolbar')
  await expect(page.getByRole('searchbox', { name: '搜索乐谱' })).toBeVisible()
  await expect(title).toBeVisible()
  expect(await logo.boundingBox()).toEqual(loadingLogo)
})
