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
    if (path === '/tools/scales') {
      for (const name of ['C6', 'C7S']) {
        const choice = page.getByRole('button', { name, exact: true })
        await choice.tap()
        await expect(choice).toHaveAttribute('aria-pressed', 'true')
      }
    }
    if (path === '/tunes') {
      await expect(page.locator('#c7s figure')).toHaveCount(1)
      await expect(page.locator('#c7s')).toContainText('C、F、G、B♭ 恰好组成 C7sus4 和弦')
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
      await expect(page.locator('#summary p strong')).toHaveText([/^C6/, /^C7S/, /^ATON/])
      const overview = page.getByRole('table', { name: '评估维度与权重总览' })
      await expect(overview.locator('tbody th')).toHaveText(['旋律音型', '动作负担', '替代指法', '音级重要性', '难句影响', '调性分布'])
      await expect(overview.getByRole('row', { name: /难句影响/ })).toContainText(/2\/3.*10%.*1\/3/)
      await expect(page.locator('#model')).toContainText('F 大调综合难度为 36.5 分')
      const countsByTuning = await reviews.locator('.tuning-ratings').evaluateAll(lists =>
        lists.map(list => Array.from(list.querySelectorAll('dd'), ({ textContent: text }) =>
          text === '全部十二个大调' ? 12 : text === '无' ? 0 : text?.split('、').length).join('／')))
      expect(countsByTuning).toEqual([
        '5／2／5', '6／1／5', '4／4／4', '9／3／0', '10／2／0', '12／0／0',
      ])
      await expect(page.locator('#periodic .tuning-ratings dd').first()).toHaveText('全部十二个大调')
      await expect(page.locator('.tunings-article').locator('select, button, a, input')).toHaveCount(0)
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

test('Tieba copies eight plain text posts with line breaks under the 2000 character limit', async ({ page }) => {
  await page.goto('/tunes')
  const toolbar = page.locator('.tuning-copy')
  await expect(toolbar.getByRole('button')).toHaveCount(8)
  const main = toolbar.getByRole('button', { name: '复制贴吧主帖' })
  const reply = toolbar.getByRole('button', { name: '复制 7 楼 · 附录' })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.plain = text },
    } })
  })
  const read = () => page.evaluate(() => document.body.dataset.plain!)
  await main.tap()
  await expect(toolbar.getByRole('status')).toContainText('已复制主帖')
  const post = await read()
  expect(post.length).toBeLessThan(2000)
  expect(post).toMatch(/^我用一套旋律难度评分方法/)
  expect(post).toContain('\r\n\r\n【选琴建议】\r\n\r\n')
  expect(post).toContain('C7S　保留完整音域的旋律首选\r\n十个')
  expect(post).not.toContain('【附录')
  expect(post).not.toContain('【优势】')
  expect(post).toContain('7 楼 · 附录')
  const sections = page.locator('article section').filter({ has: page.locator('figure') })
  for (const [i, section] of (await sections.all()).entries()) {
    const button = toolbar.locator('.tuning-copy-images button').nth(i)
    expect(post).toContain((await button.innerText()).replace('复制 ', ''))
    await button.tap()
    await expect(toolbar.getByRole('status')).toContainText(`已复制${i + 1} 楼`)
    const text = await read()
    expect(text.length).toBeLessThan(2000)
    if (i === 4) expect(text).toContain('C7sus4 和弦。我因此将这套调音命名为 C7S。')
    expect(text.startsWith(await section.locator('h3, h4').innerText())).toBeTruthy()
    expect(text.match(/【优势】/g)).toHaveLength(1)
    expect(text.match(/图 \d　/g)).toHaveLength(1)
    expect(text).toContain('\r\n\r\n【难吹】')
    for (const line of await section.locator('p, dd, figcaption, .tuning-formula').allInnerTexts()) {
      expect(text.replaceAll('\r\n', '\n')).toContain(line)
    }
  }
  await reply.tap()
  await expect(toolbar.getByRole('status')).toContainText('已复制7 楼 · 附录')
  const appendix = await read()
  expect(appendix.length).toBeLessThan(2000)
  expect(appendix).toMatch(/^【附录　旋律难度评分方法】\r\n\r\n/)
  expect(appendix).not.toContain('【优势】')
  expect(appendix).toContain('参考资料')
  const tables = await page.locator('#model table').evaluateAll(items =>
    items.map(table => [...table.querySelectorAll('tr')].map(row => [...row.cells].map(cell => cell.textContent!))))
  expect(tables).toHaveLength(5)
  for (const rows of tables) {
    for (const cells of rows.slice(1)) {
      expect(appendix.split('\r\n').some(line =>
        line.startsWith(`【${cells[0]}】`) && cells.every(c => line.includes(c)))).toBeTruthy()
    }
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => false
  })
  await reply.tap()
  await expect(toolbar.getByRole('textbox')).toHaveValue(appendix.replaceAll('\r\n', '\n'))
  await main.tap()
  await expect(toolbar.getByRole('textbox')).toHaveValue(post.replaceAll('\r\n', '\n'))
})

test('each tuning diagram downloads as a named high-resolution PNG without copying', async ({ page }) => {
  await page.goto('/tunes')
  const links = page.locator('.tuning-copy-images a[download$=".png"]')
  await expect(links).toHaveCount(6)
  const names = ['标准', 'C6', '减音阶', '全吹吸', 'C7S', 'ATON']
  for (const [i, link] of (await links.all()).entries()) {
    const pending = page.waitForEvent('download')
    await link.tap()
    const download = await pending
    expect(download.suggestedFilename()).toBe(`图${i + 1}-${names[i]}调音.png`)
    expect(await download.failure()).toBeNull()
    expect(await link.evaluate(async (anchor: HTMLAnchorElement) => {
      const image = new Image()
      image.src = anchor.href
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    })).toEqual([1236, 1176])
  }
})
