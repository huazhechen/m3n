import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'
import type { Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true })

test('touch library keeps sticky search aligned', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:library-view', 'category')
    localStorage.setItem('m3n:local-scores', JSON.stringify(Array.from({ length: 40 }, (_, index) => ({
      id: `local-sticky-${index}`, source: `{title="置顶测试 ${String(index + 1).padStart(2, '0')}"}{4/4}\nN: 1 2 3 4 |||`,
      createdAt: '2026-12-01T00:00:00Z',
    }))))
  })
  await page.goto('/tools/metronome', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.tools-page')
  await checkPendingPage(page, { module: 'ScoresPage', path: '/', ready: '.library-toolbar', header: 'library' },
    () => page.locator('.brand-mark').click())
  const search = page.getByRole('searchbox', { name: '搜索乐谱', exact: true })
  const header = page.locator('.library-page-header')
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await search.fill('置顶测试')
    await expect(page.locator('.is-local-card')).toHaveCount(40)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2))
    await expect.poll(async () => (await header.boundingBox())!.y, { intervals: [20, 40, 80, 100] }).toBe(0)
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
    expect(await dropdown.getByRole('link').allTextContents()).toEqual(['音阶', '调音', '节拍器', '视奏练耳', '制谱'])
    await expect(dropdown.getByRole('link', { name: '音阶', exact: true })).toBeVisible()
    await expect(dropdown.getByRole('link', { name: '节拍器', exact: true })).toBeVisible()
    const bounds = (await dropdown.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect(bounds.y).toBeGreaterThanOrEqual(navigation.y + navigation.height)
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveCount(0)
  }
  for (const [label, path] of [['音阶', '/tools/scales'], ['调音', '/tunes'], ['节拍器', '/tools/metronome']]) {
    await header.getByRole('button', { name: '更多', exact: true }).click()
    const navigate = () => header.getByRole('link', { name: label, exact: true }).click()
    if (path === '/tools/scales' || path === '/tunes') await checkPendingPage(page,
      { module: path === '/tunes' ? 'HarmonicaTuningsPage' : 'HarmonicaScalesPage', path, ready: '.tools-page', header: 'tool' }, navigate)
    else {
      await navigate()
      await expect(page).toHaveURL(path)
      await waitForMount(page, '.tools-page')
    }
    await expect(page.locator('.tools-page')).toBeVisible()
    if (path === '/tunes') {
      await expect(page.locator('.tools-page > :last-child')).toHaveClass("tunings-article")
      await expect(page.locator('.tools-page [download], .tools-page textarea')).toHaveCount(0)
      await expect(page.locator('#model table')).toHaveCount(5)
      const diagrams = page.locator('.tuning-diagram img')
      await expect(diagrams).toHaveCount(6)
      await expect(page.locator('.tunings-intro .tuning-formula')).toHaveCount(0)
      const reviews = page.locator('.tunings-article section').filter({ has: page.locator('figure') })
      for (const review of await reviews.all()) {
        await expect(review.locator('.tuning-tradeoffs dt')).toHaveText(['优势', '劣势'])
        await expect(review.locator('.tuning-ratings dt')).toHaveText(['好吹', '能吹', '难吹'])
      }
      await expect(page.locator('#diminished .tuning-tradeoffs dd').last()).toContainText('四个调')
      await expect(page.locator('#comparison .tuning-ratings dd').last()).toHaveText('D、E、G、A、B')
      await expect(page.locator('#diminished .tuning-ratings dd').nth(1)).toHaveText('D、G♭、A、B')
      await expect(page.locator('#summary h2')).toHaveText('第三章　终极答案')
      await expect(page.locator('#summary h3')).toHaveText([/综合首选 C6/, /两个选择/])
      await expect(page.locator('#summary p')).toHaveText([
        /标准调音.*C6/, /14 组增至 16 组.*C6 是最佳调音方案/, /C6S.*4 组/, /Cm7.*9 组.*B6/,
      ])
      const overview = page.getByRole('table', { name: '评估维度与权重总览' })
      await expect(overview.locator('tbody th')).toHaveText(['旋律音型', '动作负担', '替代指法', '音级重要性', '难句影响', '调性分布'])
      await expect(overview.getByRole('row', { name: /难句影响/ })).toContainText(/2\/3.*10%.*1\/3/)
      await expect(page.locator('#model')).toContainText('F 大调综合难度为 36.5 分')
      const countsByTuning = await reviews.locator('.tuning-ratings').evaluateAll(lists =>
        lists.map(list => Array.from(list.querySelectorAll('dd'), ({ textContent: text }) =>
          text === '全部十二个大调' ? 12 : text === '无' ? 0 : text?.split('、').length).join('／')))
      expect(countsByTuning).toEqual([
        '5／2／5', '6／1／5', '4／4／4', '9／3／0', '8／4／0', '12／0／0',
      ])
      await expect(page.locator('#periodic .tuning-ratings dd').first()).toHaveText('全部十二个大调')
      await expect(page.locator('.tuning-diagram button')).toHaveCount(6)
      for (const diagram of await diagrams.all()) {
        const url = await diagram.evaluate((image: HTMLImageElement) => image.src)
        expect(url).toMatch(/\/assets\/tuning-[\w-]+\.svg$/)
        const response = await page.request.get(url)
        expect(response.ok()).toBe(true)
        expect(response.headers()['content-type']).toContain('image/svg+xml')
        const counts = await page.evaluate(source => {
          const svg = new DOMParser().parseFromString(source, 'image/svg+xml')
          const tiles = Array.from(svg.querySelectorAll('[data-continuity]'))
          const labels = tiles.map(tile => tile.querySelector('text')?.textContent ?? '')
          return [svg.querySelectorAll('[data-key]').length, tiles.length,
            labels.every((label, i) => /^[A-G][♭♯]?$/.test(label)
              && tiles[i]!.querySelector('title')?.textContent?.startsWith(label))]
        }, await response.text())
        expect(counts).toEqual([12, 48, true])
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.goBack()
    await expect(header).toBeVisible()
    await expect(header.locator('.tools-dropdown')).toHaveCount(0)
  }
  await checkPendingPage(page, { module: 'ScoreReaderPage', path: '/local-sticky-0', ready: '.score-paper svg', header: 'reader' },
    () => page.getByRole('link', { name: '置顶测试 01，查看乐谱', exact: true }).click())
})

test('legacy library path falls back to the root and editor exposes a single guide link', async ({ page }) => {
  for (const path of ['/scores/local-retired', '/unknown-score']) {
    await page.goto(path)
    await expect(page).toHaveURL('/')
  }
  await expect(page.getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
  await waitForMount(page, '.library-toolbar')
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.evaluate(() => localStorage.removeItem('m3n:draft:new'))
  await checkPendingPage(page, { module: 'EditorPage', path: '/editor', ready: '.editor-container', header: 'editor' },
    () => page.getByRole('link', { name: '制谱', exact: true }).click())
  await expect(page.locator('.editor-container .diagnostics')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '更多', exact: true })).toHaveCount(0)
  await expect(page.locator('.top-nav').getByRole('link', { name: '指南', exact: true })).toHaveCount(1)
  await checkPendingPage(page, { module: 'DocumentationPage', path: '/editor/docs', ready: '.book-layout', header: 'documentation' },
    () => page.getByRole('link', { name: '指南', exact: true }).click())
  await waitForMount(page, '.book-layout')
  await expect(page.locator('.book-layout')).toBeVisible()
  await page.locator('.brand-mark').click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: '谱间', exact: true })).toBeVisible()
})

// Every header kind is checked while its actual lazy module is held, inside
// navigation flows that already visit it. Documentation has its own notation controls.
async function checkPendingPage(page: Page, destination: {
  module: string; path: string; ready: string; header: 'library' | 'tool' | 'reader' | 'editor' | 'documentation'
}, navigate: () => Promise<unknown>) {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const pattern = new RegExp('/assets/' + destination.module + '-[^/]+\\.js$')
  const brand = page.locator('.brand-mark')
  const title = destination.header === 'library'
    ? page.getByRole('heading', { name: '谱间', exact: true })
    : page.getByRole('link', { name: '谱间', exact: true }).and(brand)
  const more = page.locator('.top-nav').getByRole('button', { name: '更多', exact: true })
  const menuCount = destination.header === 'library' ? 1 : 0
  let loadingLogo
  await page.route(pattern, async route => { await held; await route.continue() })
  try {
    await navigate()
    await expect(page).toHaveURL(destination.path)
    await expect(page.getByRole('status').filter({ hasText: '正在加载页面…' })).toBeVisible()
    await expect(title).toBeVisible()
    await expect(more).toHaveCount(menuCount)
    loadingLogo = await brand.locator('img').boundingBox()
  } finally { release() }
  await waitForMount(page, destination.ready)
  await expect(page.locator(destination.ready).first()).toBeVisible()
  await expect(title).toBeVisible()
  await expect(more).toHaveCount(menuCount)
  expect(await brand.locator('img').boundingBox()).toEqual(loadingLogo)
  await page.unroute(pattern)
}

test('Zhihu copy embeds six score images with captions and preserves table values as labeled paragraphs', async ({ page }) => {
  await page.goto('/tunes')
  const toolbar = page.locator('.tuning-copy')
  await expect(toolbar.locator('button, input')).toHaveCount(1)
  const button = toolbar.getByRole('button', { name: '一键复制为知乎内容' })
  await expect(button).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      async writeText(text: string) {
        document.body.dataset.plain = text
      },
      async write([item]: ClipboardItem[]) {
        const html = await (await item.getType('text/html')).text()
        const text = await (await item.getType('text/plain')).text()
        const body = new DOMParser().parseFromString(html, 'text/html')
        document.body.dataset.copied = JSON.stringify({
          allTables: body.querySelectorAll('table').length,
          paragraphs: [...body.querySelectorAll('p')].map(p => p.textContent),
          images: body.querySelectorAll('img').length,
          captions: [...body.querySelectorAll('p > img[src^="data:image/png;base64,"]')]
            .map(img => img.parentElement?.nextElementSibling?.textContent),
          headings: body.querySelectorAll('h2, h3').length,
          labels: [...body.querySelectorAll('p > strong')].map(el => el.textContent),
          controls: body.querySelectorAll('h1, button, nav').length,
          text,
        })
      },
    } })
  })
  const cm7 = page.locator('#periodic img')
  await cm7.scrollIntoViewIfNeeded()
  await expect(cm7).toHaveJSProperty('naturalWidth', 618)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载Cm7调音高清 PNG' }).tap()
  expect((await download).suggestedFilename()).toBe('图6-Cm7调音.png')
  await expect(cm7).toHaveAttribute('src', /^data:image\/png;base64,/)
  await expect(cm7).toHaveJSProperty('naturalWidth', 2472)
  await expect(cm7).toHaveJSProperty('naturalHeight', 2352)
  await button.tap()
  await expect(toolbar.getByRole('status')).toContainText('已复制正文')
  const mobile = await page.evaluate(() => JSON.parse(document.body.dataset.copied!))
  expect(mobile).toMatchObject({ images: 6, allTables: 0, controls: 0 })
  expect(mobile.captions).toEqual(await page.locator('article figcaption').allTextContents())
  expect(mobile.headings).toBe(await page.locator('article h2, article h3').count())
  expect(mobile.labels).toEqual(expect.arrayContaining(['【优势】', '【劣势】']))
  expect(mobile.text).toMatch(/^我设计了一套旋律难度评分方法/)
  expect(mobile.text).toContain('参考资料')
  const tables = await page.locator('#model table').evaluateAll(items =>
    items.map(table => [...table.querySelectorAll('tr')].map(row => [...row.cells].map(cell => cell.textContent!))))
  await expect(toolbar.locator('img, [download]')).toHaveCount(0)
  expect(mobile.text).toContain('图 6　Cm7调音')
  expect(mobile.text).toContain('C6S')
  expect(mobile.text).not.toContain('高清 PNG')
  await expect(toolbar.locator('select')).toHaveCount(0)
  for (const rows of tables) {
    for (const cells of rows.slice(1)) {
      const line = mobile.paragraphs.find((p: string) =>
        p.startsWith(`【${cells[0]}】`) && cells.every(c => p.includes(c)))
      expect(line).toBeTruthy()
      expect(mobile.text).toContain(line)
    }
  }
  expect(mobile.text).toMatch(/【单向二度】原始分 [\d.]+，换算分 [\d.]+，权重 4。/)
  expect(mobile.text).toContain('【优势】')
  await expect(page.locator('#model table')).toHaveCount(5)
  await page.evaluate(() => {
    document.execCommand = () => false
    navigator.clipboard.write = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  await button.tap()
  await expect(toolbar.getByRole('status')).toContainText('仅复制了纯文本')
  expect(await page.evaluate(() => document.body.dataset.plain)).toBe(mobile.text)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => false
  })
  await button.tap()
  await expect(page.getByRole('textbox', { name: '文章正文' })).toHaveValue(mobile.text)
})
