import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test('work display fetches its own source and uses the shared face with fallback for arbitrary text', async ({ page }) => {
  const requests: string[] = []
  const sources: string[] = []
  page.on('request', request => { if (request.url().endsWith('font-scope-work.m3n')) sources.push(request.url()) })
  page.on('request', request => { if (/\.(woff2?|ttf|otf)(?:[?#]|$)/.test(request.url())) requests.push(request.url()) })
  await page.route('**/works-catalog.json', route => route.fulfill({ json: [{
    slug: 'font-scope', title: '任意文字蝴蝶🦋', sourcePath: 'font-scope.m3n', sourceUrl: 'assets/font-scope-work.m3n', modifiedAt: 0,
  }] }))
  await page.route('**/assets/font-scope-work.m3n', route => route.fulfill({
    contentType: 'text/plain', body: '{title="任意文字蝴蝶🦋"}{key=C}{4/4}\nN: 1 2 3 4 |||',
  }))
  await page.goto('/works/font-scope', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('link', { name: '谱间', exact: true })).toHaveAttribute('href', '/')
  await expect(page.locator('.top-nav').getByRole('button', { name: '更多', exact: true })).toHaveCount(0)
  await expect(page.locator('.top-nav').getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
  await expect(page.locator('.score-paper svg').first()).toHaveAttribute('data-m3n-metrics', 'font-design')
  expect(requests).toEqual([expect.stringMatching(/NotoSansSC-Regular-.*\.woff2$/)])
  expect(sources).toHaveLength(1)
  await page.goto('/works/font-scope/edit', { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveURL('/works/font-scope')
  await expect(page.locator('.editor-container')).toHaveCount(0)
})

test('reader prepares rendering and embedded fonts before a slow source package finishes', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.route('**/*-scores.json.gz', async route => { await held; await route.continue() })
  try {
    await page.goto('/catalog-probe', { waitUntil: 'domcontentloaded' })
    await expect.poll(() => page.evaluate(() =>
      ['Barlow Semi Condensed', 'Bravura', 'Noto Sans SC'].every(family => [...document.fonts].some(font => font.family.replace(/["']/g, '') === family && font.status === 'loaded')),
    ), { intervals: [20, 40, 80, 100] }).toBe(true)
    await expect.poll(() => requests.some(url => /width-measurement-.*\.js$/.test(url)), { intervals: [20, 40, 80, 100] }).toBe(true)
    expect(requests.some(url => /staff-score-.*\.js$/.test(url))).toBe(false)
    await expect(page.locator('.score-paper svg')).toHaveCount(0)
    expect(requests.filter(url => /\.(woff2?|ttf|otf)(?:[?#]|$)/.test(url))).toEqual([expect.stringMatching(/NotoSansSC-Regular-.*\.woff2$/)])
  } finally { release() }
  await waitForMount(page, '.score-paper svg')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect.poll(() => requests.some(url => /staff-score-.*\.js$/.test(url))).toBe(true)
  await page.goto('/editor/catalog-probe', { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveURL('/catalog-probe')
  await expect(page.locator('.editor-container')).toHaveCount(0)
})

test('catalog failure is isolated to catalog routes and can be retried in place', async ({ page }) => {
  let requests = 0
  await page.route('**/score-catalog.json', route => {
    requests++
    return requests === 1 ? route.abort() : route.continue()
  })
  await page.goto('/tools/metronome', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: '节拍器' })).toBeVisible()
  expect(requests).toBe(0)
  await page.getByRole('link', { name: '谱间', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('曲库目录加载失败')
  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.locator('.score-card').first()).toBeVisible()
  expect(requests).toBe(2)
})
