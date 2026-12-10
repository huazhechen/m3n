import { expect, test } from './fixtures'
import { readFileSync } from 'node:fs'
import { waitForMount } from './page-ready'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1133, height: 744 } })

test('Android QQ suppresses the host top inset except in fullscreen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile MQQBrowser/6.2 QQ/9.3.10.37675' })
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  // The loading header is replaced when the catalog mounts; measure the
  // settled page so a detached loading header cannot yield a null box.
  await waitForMount(page, '.score-card')
  // Desktop Chromium has no native status bar; keep the real CSS cascade.
  const css = readFileSync(new URL('../../src/styles/base.css', import.meta.url), 'utf8')
    .replaceAll('env(safe-area-inset-top, 0px)', '64px')
    .replaceAll('env(safe-area-inset-bottom, 0px)', '20px')
  await page.addStyleTag({ content: css })
  const safeTop = () => page.evaluate(() => getComputedStyle(document.body, '::before').height)
  await expect.poll(safeTop, { intervals: [20, 40, 80, 100] }).toBe('0px')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-safe-bottom').trim())).toBe('20px')
  await expect(page.locator('.top-nav')).toBeVisible()
  expect((await page.locator('.top-nav').boundingBox())!.y).toBeLessThan(10)
  await page.evaluate(() => {
    const button = document.createElement('button')
    button.textContent = 'Test fullscreen'
    button.onclick = () => { void document.documentElement.requestFullscreen() }
    document.body.prepend(button)
  })
  await page.getByRole('button', { name: 'Test fullscreen', exact: true }).click()
  await expect.poll(safeTop, { intervals: [20, 40, 80, 100] }).toBe('64px')
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(safeTop, { intervals: [20, 40, 80, 100] }).toBe('0px')
})
