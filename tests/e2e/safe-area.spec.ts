import { expect, test } from './fixtures'
import { readFileSync } from 'node:fs'
import { openScoreSettings } from './score-settings'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 1133, height: 744 } })

test('Android QQ suppresses the host top inset except in fullscreen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile MQQBrowser/6.2 QQ/9.3.10.37675' })
  })
  await page.goto('/')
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
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-ios-standalone', '')
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').height)).toBe('24px')
  const header = page.locator('.top-nav')
  expect((await header.boundingBox())!.y).toBeGreaterThanOrEqual(24)
  await page.evaluate(() => scrollTo(0, 500))
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(24)
})

test('safe areas keep navigation, menus and playback clear without adding both margins', async ({ page }) => {
  await page.addInitScript(() => {
    // Chromium has no device status bar. Exercise the same CSS variables with
    // nonzero insets, including full navigations and sticky scrolling.
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--ui-safe-top', '24px')
      document.documentElement.style.setProperty('--ui-safe-bottom', '20px')
    })
    localStorage.setItem('m3n:render-mode', 'paged')
    localStorage.setItem('m3n:local-scores', JSON.stringify(Array.from({ length: 40 }, (_, index) => ({
      id: `local-safe-${index}`, createdAt: '2026-12-01T00:00:00Z',
      source: `{title="Safe area ${index}"}{4/4}\nN: ` + Array.from({ length: index ? 1 : 30 }, () => '1 2 3 4 |').join(' {br} ') + ' |||',
    }))))
  })
  await page.goto('/')
  expect((await page.locator('.top-nav').boundingBox())!.y).toBeGreaterThanOrEqual(24)
  await page.goto('/scores')
  await page.getByRole('searchbox', { name: '搜索乐谱', exact: true }).fill('Safe area')
  await expect(page.locator('.is-local-card')).toHaveCount(40)
  await page.evaluate(() => scrollTo(0, 1000))
  await expect.poll(async () => (await page.locator('.library-page-header').boundingBox())!.y).toBe(24)
  await expect(page.getByRole('searchbox', { name: '搜索乐谱', exact: true })).toBeInViewport()

  await page.goto('/scores/local-safe-0')
  const paper = page.locator('.score-paper')
  await expect(paper).toHaveAttribute('data-viewport-paged', 'true')
  const header = page.locator('.reader-top-nav')
  const transport = page.locator('.control-transport')
  for (const [top, bottom] of [[24, 20], [0, 0]]) {
    await page.evaluate(({ top, bottom }) => {
      document.documentElement.style.setProperty('--ui-safe-top', `${top}px`)
      document.documentElement.style.setProperty('--ui-safe-bottom', `${bottom}px`)
      scrollTo(0, 0)
    }, { top, bottom })
    const space = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize) / 3)
    await expect.poll(async () => (await header.boundingBox())!.y).toBe(Math.max(space, top))
    await expect.poll(async () => 744 - (await transport.boundingBox())!.y - (await transport.boundingBox())!.height).toBeCloseTo(Math.max(space * 2, bottom), 1)
    const sheet = (await paper.locator('.score-page-sheet').first().boundingBox())!
    expect(sheet.y).toBeGreaterThanOrEqual(top)
    expect(sheet.y + sheet.height).toBeLessThanOrEqual((await transport.boundingBox())!.y)
    // Zero-inset menus use the same positioning covered by reader-layout.
    // Keep the dynamic inset reset checks here without repeating every menu.
    if (top === 0) continue
    await openScoreSettings(page)
    const more = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
    expect((await more.boundingBox())!.y).toBeGreaterThanOrEqual((await header.boundingBox())!.y + (await header.boundingBox())!.height)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '节拍器', exact: true }).click()
    const metronome = page.getByRole('dialog', { name: '节拍器设置', exact: true })
    expect((await metronome.boundingBox())!.y).toBeGreaterThanOrEqual((await header.boundingBox())!.y + (await header.boundingBox())!.height)
    await page.keyboard.press('Escape')
    await openScoreSettings(page, 'playback')
    const playback = (await page.getByRole('dialog', { name: '播放设置', exact: true }).boundingBox())!
    expect(playback.y + playback.height).toBeLessThanOrEqual((await transport.boundingBox())!.y - 7)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
    expect((await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).boundingBox())!.y).toBeGreaterThanOrEqual(top)
    await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  }
})
