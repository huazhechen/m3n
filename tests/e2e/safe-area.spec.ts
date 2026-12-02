import { expect, test } from './fixtures'
import { readFileSync } from 'node:fs'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1133, height: 744 } })

test('Android QQ suppresses the host top inset except in fullscreen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile MQQBrowser/6.2 QQ/9.3.10.37675' })
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  // Desktop Chromium has no native status bar; keep the real CSS cascade.
  const css = readFileSync(new URL('../../src/styles/base.css', import.meta.url), 'utf8')
    .replaceAll('env(safe-area-inset-top, 0px)', '64px')
    .replaceAll('env(safe-area-inset-bottom, 0px)', '20px')
  await page.addStyleTag({ content: css })
  const safeTop = () => page.evaluate(() => getComputedStyle(document.body, '::before').height)
  await expect.poll(safeTop).toBe('0px')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-safe-bottom').trim())).toBe('20px')
  expect((await page.locator('.top-nav').boundingBox())!.y).toBeLessThan(10)
  await page.evaluate(() => {
    const button = document.createElement('button')
    button.textContent = 'Test fullscreen'
    button.onclick = () => { void document.documentElement.requestFullscreen() }
    document.body.prepend(button)
  })
  await page.getByRole('button', { name: 'Test fullscreen', exact: true }).click()
  await expect.poll(safeTop).toBe('64px')
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(safeTop).toBe('0px')
})

test('iOS home-screen mode reserves its status bar fallback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)' })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
    Object.defineProperty(navigator, 'standalone', { value: false })
    const original = window.matchMedia.bind(window)
    window.matchMedia = query => {
      const result = original(query)
      if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true })
      return result
    }
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-ios-standalone', '')
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').height)).toBe('24px')
  const header = page.locator('.top-nav')
  expect((await header.boundingBox())!.y).toBeGreaterThanOrEqual(24)
  await page.evaluate(() => scrollTo(0, 500))
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(24)
})
