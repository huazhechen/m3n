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
  expect(fonts).toBe(1)
})

test('library, reader and cancelled export share two packages and three TTFs', async ({ page }) => {
  const requests: string[] = []
  const errors: string[] = []
  page.on('request', request => { if (/\.(gz|ttf|woff2)(?:\?|$)/.test(request.url())) requests.push(request.url()) })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/scores')
  await expect.poll(() => requests.filter(url => url.endsWith('.gz')).length).toBe(2)
  await page.locator('a.score-card').filter({ hasText: '小星星' }).first().click()
  await expect(page.locator('svg[data-engine="m3n"]').first()).toBeVisible()
  const installed = await page.evaluate(() => [...document.fonts].map(font => ({ family: font.family, status: font.status })))
  expect(installed.some(font => font.family === 'Noto Sans SC' && font.status === 'loaded')).toBe(true)
  expect(requests.filter(url => /\.(ttf|woff2)$/.test(url))).toEqual([])
  await page.goBack()
  await expect(page.getByRole('button', { name: '导出全量谱集' })).toBeVisible()
  await page.getByRole('button', { name: '导出全量谱集' }).click()
  await page.getByRole('dialog', { name: '导出全量谱集' }).getByRole('button', { name: '简谱', exact: true }).click()
  await expect(page.getByText('第 2/3 阶段：排版乐谱', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(requests.filter(url => url.endsWith('.gz'))).toHaveLength(2)
  expect(requests.filter(url => /\.(ttf|woff2)$/.test(url))).toEqual([])
  expect(errors).toEqual([])
})

test('home examples use only their shared Chinese TTF', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => { if (/NotoSansSC/.test(request.url())) requests.push(request.url()) })
  await page.goto('/')
  await expect(page.locator('svg[data-m3n-font-scope="examples"]').first()).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatch(/NotoSansSC-examples-[\w-]+\.ttf$/)
})

test('work display and PNG/PDF exports reuse the works TTF in both notations', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => { if (/NotoSansSC/.test(request.url())) requests.push(request.url()) })
  await page.route('**/works-catalog.json', route => route.fulfill({ json: [{
    slug: 'font-scope', title: '演唱', sourcePath: 'font-scope.m3n', sourceUrl: 'assets/font-scope-work.m3n', modifiedAt: 0,
  }] }))
  await page.route('**/assets/font-scope-work.m3n', route => route.fulfill({
    contentType: 'text/plain', body: '{title=演唱}{key=C}{4/4}\nN: 1 2 3 4 |||',
  }))
  await page.goto('/works/font-scope')
  const { selectNotationMode } = await import('./score-settings')
  for (const mode of ['首调', '五线谱'] as const) {
    await selectNotationMode(page, mode)
    await page.keyboard.press('Escape')
    await expect(page.locator('.score-paper svg[data-m3n-font-scope="works"]').first()).toBeVisible()
    await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
    for (const format of ['PNG', 'PDF']) {
      await page.getByRole('button', { name: '打印', exact: true }).click()
      const dialog = page.locator('.export-dialog')
      await expect(dialog.locator('.export-preview')).toHaveAttribute('aria-busy', 'false')
      const downloading = page.waitForEvent('download')
      await dialog.getByRole('button', { name: format, exact: true }).click()
      expect(await (await downloading).failure()).toBeNull()
      await expect(dialog).not.toBeVisible()
    }
  }
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatch(/NotoSansSC-works-[\w-]+\.ttf$/)
})
