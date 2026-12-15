import { expect, test } from './fixtures'

const entry = /\/assets\/index-[\w-]+\.js$/

test('a missing entry retries once, restores the deep link and stops watching after mount', async ({ page }) => {
  let attempts = 0
  await page.route(entry, route => ++attempts === 1 ? route.fulfill({ status: 404 }) : route.continue())
  await page.goto('/tools/sight-reading?mode=ear#practice', { waitUntil: 'commit' })
  await expect(page.getByText('开始练习')).toBeVisible()
  await expect(page).toHaveURL('/tools/sight-reading?mode=ear#practice')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('m3n:startup-error', { detail: 'late error' })))
  await expect(page.locator('#startup')).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('repeated entry failure leaves an independent retry button even without storage or styles', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', {
    get() { throw new DOMException('Blocked', 'SecurityError') },
  }))
  let attempts = 0
  await page.route('**/*.css', route => route.abort())
  await page.route(entry, route => ++attempts <= 2 ? route.abort() : route.continue())
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.getByText('谱间暂时无法打开')).toBeVisible()
  await page.getByText('错误详情').click()
  await expect(page.locator('#startup-reason')).toContainText('启动脚本加载失败')
  expect(attempts).toBe(2)
  await page.unroute('**/*.css')
  await page.getByRole('button', { name: '重新加载' }).click()
  await expect(page.locator('.score-library-page')).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(attempts).toBe(3)
})

test('initial route import failure recovers on a browser without Array.at', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(Array.prototype, 'at'))
  let attempts = 0
  await page.route('**/assets/ScoresPage-*.js', route => ++attempts === 1 ? route.abort() : route.continue())
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.score-library-page .score-list').first()).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(attempts).toBe(2)
})

test('a stalled startup times out once and a late successful mount clears the notice', async ({ page }) => {
  await page.clock.install()
  let release!: () => void
  const stalled = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/ScoresPage-*.js', async route => {
    await stalled
    await route.continue()
  })
  try {
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.locator('#startup')).toBeVisible()
    for (const [width, height] of [[390, 844], [744, 1133], [844, 390]] as const) {
      await page.setViewportSize({ width, height })
      const panel = await page.locator('#startup-panel').boundingBox()
      expect(panel!.x + panel!.width / 2).toBeCloseTo(width / 2, 0)
      expect(panel!.y + panel!.height / 2).toBeCloseTo(height / 2, 0)
      await expect(page.locator('#startup-title')).toHaveCSS('text-align', 'center')
    }
    await page.clock.fastForward(21000)
    await page.waitForURL(/_m3n_retry=/, { waitUntil: 'commit' })
    await expect(page.locator('#startup')).toBeVisible()
    await page.clock.fastForward(21000)
    await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible()
    await expect(page.locator('#startup-reason')).toContainText('超时')
  } finally { release() }
  await expect(page.locator('.score-library-page')).toBeVisible()
  await expect(page.locator('#startup')).toHaveCount(0)
  await expect(page).toHaveURL('/')
})
