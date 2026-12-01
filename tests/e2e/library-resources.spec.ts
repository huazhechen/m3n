import { expect, test } from '@playwright/test'

test('library retries a failed package before enabling export', async ({ page }) => {
  let sources = 0, fonts = 0
  page.on('request', request => { if (request.url().endsWith('-score-fonts.bin.gz')) fonts++ })
  await page.route('**/*-scores.json.gz', async route => {
    sources++
    if (sources === 1) await route.fulfill({ status: 503, body: 'Unavailable' })
    else await route.continue()
  })
  await page.goto('/scores')
  await page.getByRole('button', { name: '加载失败，点击重试' }).click()
  await expect(page.getByRole('button', { name: '导出全量谱集' })).toBeEnabled()
  expect(sources).toBe(2)
  expect(fonts).toBe(0)
})

test('reading defers archived fonts until full-book export', async ({ page }) => {
  const requests: string[] = []
  const errors: string[] = []
  page.on('request', request => { if (/\.(gz|ttf|woff2)(?:\?|$)/.test(request.url())) requests.push(request.url()) })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/scores')
  await expect.poll(() => requests.filter(url => url.endsWith('.gz')).length).toBe(1)
  await page.locator('a.score-card-content').filter({ hasText: '小星星' }).first().click()
  await expect(page.locator('svg[data-engine="m3n"]').first()).toBeVisible()
  const installed = await page.evaluate(() => [...document.fonts].map(font => ({ family: font.family, status: font.status })))
  expect(installed.some(font => font.family === 'Noto Sans SC')).toBe(false)
  expect(requests.filter(url => /NotoSansSC/.test(url))).toEqual([])
  await page.goBack()
  await expect(page.getByRole('button', { name: '导出全量谱集' })).toBeVisible()
  await page.getByRole('button', { name: '导出全量谱集' }).click()
  await page.getByRole('dialog', { name: '导出全量谱集' }).getByRole('button', { name: '简谱', exact: true }).click()
  await expect.poll(() => page.evaluate(() => [...document.fonts].some(font => font.family === 'Noto Sans SC' && font.status === 'loaded'))).toBe(true)
  await expect(page.getByText('第 2/3 阶段：排版乐谱', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(requests.filter(url => url.endsWith('.gz'))).toHaveLength(2)
  expect(requests.filter(url => /NotoSansSC/.test(url))).toEqual([])
  await page.locator('a.score-card-content').first().click()
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  const families = await page.locator('.score-paper text').evaluateAll(nodes => nodes.map(node => node.getAttribute('font-family') ?? ''))
  expect(families.some(family => family.includes('Noto Sans SC'))).toBe(false)
  expect(errors).toEqual([])
})

test('home examples use system fonts without fontkit', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => { if (/NotoSansSC|fontkit|score-fonts\.bin/.test(request.url())) requests.push(request.url()) })
  await page.goto('/')
  await expect(page.locator('svg[data-m3n-font-scope="examples"]').first()).toBeVisible()
  expect(requests).toEqual([])
})

test('work display and direct PNG exports use system fonts in both notations', async ({ page }) => {
  const requests: string[] = []
  const sources: string[] = []
  page.on('request', request => { if (request.url().endsWith('font-scope-work.m3n')) sources.push(request.url()) })
  page.on('request', request => { if (/NotoSansSC|fontkit|score-fonts\.bin/.test(request.url())) requests.push(request.url()) })
  await page.route('**/works-catalog.json', route => route.fulfill({ json: [{
    slug: 'font-scope', title: '任意文字蝴蝶🦋', sourcePath: 'font-scope.m3n', sourceUrl: 'assets/font-scope-work.m3n', modifiedAt: 0,
  }] }))
  await page.route('**/assets/font-scope-work.m3n', route => route.fulfill({
    contentType: 'text/plain', body: '{title="任意文字蝴蝶🦋"}{key=C}{4/4}\nN: 1 2 3 4 |||',
  }))
  await page.goto('/works/font-scope')
  const { selectNotationMode } = await import('./score-settings')
  for (const mode of ['简谱', '五线谱'] as const) {
    await selectNotationMode(page, mode)
    await page.keyboard.press('Escape')
    await expect(page.locator('.score-paper svg[data-m3n-font-scope="works"]').first()).toBeVisible()
    await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await expect(page.getByRole('link', { name: '回到谱集', exact: true })).toHaveAttribute('href', '/works')
    await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
    const download = await downloading
    expect(await download.failure()).toBeNull()
    expect(download.suggestedFilename()).toMatch(/\.png$/)
    await expect(page.locator('dialog[open]')).toHaveCount(0)

  }
  expect(requests).toEqual([])
  expect(sources).toHaveLength(1)
})

test('reader prepares rendering and embedded fonts before a slow source package finishes', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.route('**/*-scores.json.gz', async route => { await held; await route.continue() })
  try {
    await page.goto('/scores/huan_le_song_01')
    await expect.poll(() => page.evaluate(() =>
      ['Barlow Semi Condensed', 'Bravura'].every(family => [...document.fonts].some(font => font.family.replace(/["']/g, '') === family && font.status === 'loaded')),
    )).toBe(true)
    await expect.poll(() => requests.some(url => /width-measurement-.*\.js$/.test(url))).toBe(true)
    await expect.poll(() => requests.some(url => /staff-score-.*\.js$/.test(url))).toBe(true)
    await expect(page.locator('.score-paper svg')).toHaveCount(0)
    expect(requests.filter(url => /\.(woff2?|ttf|otf)(?:[?#]|$)|score-fonts\.bin|fontkit/.test(url))).toEqual([])
  } finally { release() }
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
})
