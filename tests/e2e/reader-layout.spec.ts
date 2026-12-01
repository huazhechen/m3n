import { expect, test } from '@playwright/test'
import { openScoreSettings, selectNotationMode } from './score-settings'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:render-mode', 'continuous')
    localStorage.setItem('m3n:playback-tone', 'synth')
    localStorage.setItem('m3n:local-scores', JSON.stringify([{
      id: 'local-reader-layout', source: '{title="阅读布局与很长的乐谱标题测试"}{4/4}{60qpm}\nN: 1 2 3 4 | 4 3 2 1 |||',
      createdAt: '2026-12-01T00:00:00Z',
    }]))
  })
  await page.goto('/scores/local-reader-layout')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
})

test('reader groups navigation, reading settings and playback without overlap', async ({ page }, info) => {
  const header = page.locator('.reader-top-nav')
  const transport = page.locator('.control-transport')
  await expect(header.getByRole('link', { name: '返回乐谱库', exact: true })).toHaveAttribute('href', '/scores')
  await expect(header.locator('button')).toHaveCount(3)
  expect(await header.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  for (const button of await header.getByRole('button').all()) expect(await button.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  await expect(header.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
  await expect(transport.getByRole('button', { name: '沉浸浏览', exact: true })).toHaveCount(0)
  const pagination = header.getByRole('switch', { name: '分页', exact: true })
  await expect(pagination).toHaveAttribute('aria-checked', 'false')
  await pagination.click()
  await expect(page.locator('.score-paper')).toHaveAttribute('data-render-mode', 'paged')
  await expect(pagination).toHaveAttribute('aria-checked', 'true')
  await pagination.click()
  await expect(page.locator('.score-paper')).toHaveAttribute('data-render-mode', 'continuous')
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const more = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
  await expect(more.getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await expect(more.getByRole('link', { name: '编辑', exact: true })).toHaveAttribute('href', '/editor/local-reader-layout')
  await page.keyboard.press('Escape')
  await expect(more).not.toBeVisible()
  await openScoreSettings(page)
  const reading = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
  await expect(reading.getByRole('spinbutton', { name: '乐谱宽度', exact: true })).toBeVisible()
  await expect(reading.getByRole('switch', { name: '分页', exact: true })).toHaveCount(0)
  await expect(reading.getByRole('button', { name: /^选择音色/ })).toHaveCount(0)
  await expect(more).toBeVisible()
  await expect(page.getByRole('dialog', { name: '阅读设置', exact: true })).toHaveCount(0)
  const width = reading.getByRole('spinbutton', { name: '乐谱宽度', exact: true })
  await width.fill('610')
  await width.press('Enter')
  await expect(width).toHaveValue('610')
  await expect(page.locator('.score-paper > svg')).toHaveAttribute('width', '610')
  await reading.getByRole('button', { name: '增大乐谱宽度', exact: true }).click()
  await expect(width).toHaveValue('616')
  await width.fill('')
  await width.press('Tab')
  await expect(width).toHaveValue('616')
  for (const notation of ['五线谱', '首调'] as const) {
    await selectNotationMode(page, notation)
    await expect(page.locator('.score-paper')).toHaveAttribute('data-notation', notation === '五线谱' ? 'staff' : 'numbered')
    await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
  }
  await page.keyboard.press('Escape')
  await openScoreSettings(page, 'playback')
  const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
  await expect(playback.getByRole('button', { name: /^选择音色/ })).toBeVisible()
  await expect(playback.getByRole('button', { name: /^移调/ })).toBeVisible()
  await expect(playback.getByRole('switch', { name: '节拍器', exact: true })).toBeVisible()
  await expect(playback.getByRole('slider', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(playback.getByRole('switch', { name: '分页', exact: true })).toHaveCount(0)
  await expect(playback.locator('.control-settings-header')).toHaveCount(0)
  expect((await playback.boundingBox())!.height).toBeLessThan(240)
  await page.keyboard.press('Escape')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (const bar of [header, transport]) {
      const bounds = (await bar.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(16)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 16)
    }
    if (width === 320 || width === 390) {
      const scoreBounds = (await page.locator('.score-reader').boundingBox())!
      expect(scoreBounds.x).toBe(9)
      expect(scoreBounds.width).toBe(width - 18)
    }
    const playerBounds = (await transport.boundingBox())!
    expect(844 - playerBounds.y - playerBounds.height).toBeGreaterThanOrEqual(16)
    const immersion = page.locator('.score-reader').getByRole('button', { name: '沉浸浏览', exact: true })
    const before = (await immersion.boundingBox())!
    await immersion.click()
    await expect(transport).not.toBeVisible()
    await expect(header.getByRole('button', { name: '更多', exact: true })).not.toBeVisible()
    const exit = page.locator('.score-reader').getByRole('button', { name: '退出沉浸浏览', exact: true })
    await expect(exit).toBeVisible()
    const after = (await exit.boundingBox())!
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1)
    expect(after.y).toBeGreaterThanOrEqual(16)
    await exit.hover()
    expect(await exit.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, opacity: getComputedStyle(element).opacity, iconOpacity: getComputedStyle(element.querySelector('svg')!).opacity }))).toEqual({ background: 'rgba(0, 0, 0, 0)', opacity: '1', iconOpacity: '1' })
    await page.screenshot({ path: info.outputPath(`reader-immersive-${width}.png`) })
    await exit.click()
    await expect(transport).toBeVisible()
    if (width === 1440) expect((await transport.boundingBox())!.width).toBeLessThanOrEqual(460)
    await page.screenshot({ path: info.outputPath(`reader-layout-${width}.png`) })
  }
})

test.describe('touch targets', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } })
  test('keeps 44px targets and a visible title on a narrow phone', async ({ page }, info) => {
    const buttons = page.locator('.reader-top-nav button, .reader-back, .reader-immersion-toggle, .control-transport button')
    for (const button of await buttons.all()) {
      const bounds = (await button.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
    }
    const title = (await page.locator('.reader-title').boundingBox())!
    const actions = (await page.locator('.score-reader-actions').boundingBox())!
    expect(title.width).toBeGreaterThan(40)
    expect(await page.locator('.score-reader-actions').evaluate(element => getComputedStyle(element).gap)).toBe('0px')
    expect(title.x + title.width).toBeLessThanOrEqual(actions.x)
    await openScoreSettings(page)
    const reading = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
    await expect(reading).toBeVisible()
    const bounds = (await reading.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(16)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(304)
    await page.screenshot({ path: info.outputPath('reader-menu-phone.png') })
  })
})

test('home and library share the flat navigation style and side margins', async ({ page }, info) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/', '/scores']) {
      await page.goto(path)
      const header = page.locator('.top-nav')
      await expect(header).toBeVisible()
      expect(await header.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
      for (const action of await header.locator('nav a, nav button').all()) {
        const style = await action.evaluate(element => ({ shadow: getComputedStyle(element).boxShadow, border: getComputedStyle(element).borderTopColor }))
        expect(style.shadow).toBe('none')
        expect(style.border).toBe(path === '/' ? 'rgb(207, 211, 202)' : 'rgba(0, 0, 0, 0)')
      }
      const bounds = (await header.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(16)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 16)
      await page.screenshot({ path: info.outputPath(`${path === '/' ? 'home' : 'library'}-header-${width}.png`) })
    }
  }
})


test('reader metronome dialog stays compact at desktop and phone sizes', async ({ page }, info) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: '节拍器', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '节拍器设置', exact: true })
    const bounds = (await dialog.boundingBox())!
    expect(bounds.width).toBeLessThanOrEqual(340)
    expect(bounds.height).toBeLessThan(540)
    const step = (await dialog.getByRole('button', { name: '速度增加 1 BPM', exact: true }).boundingBox())!
    expect(step.height).toBeLessThanOrEqual(48)
    const bpm = Number(await dialog.getByLabel('当前速度').textContent())
    await dialog.getByRole('button', { name: '速度增加 1 BPM', exact: true }).click()
    await expect(dialog.getByLabel('当前速度')).toHaveText(String(bpm + 1))
    await page.screenshot({ path: info.outputPath(`compact-metronome-${width}.png`) })
    await page.keyboard.press('Escape')
    await openScoreSettings(page, 'playback')
    await page.screenshot({ path: info.outputPath(`compact-playback-${width}.png`) })
    await page.keyboard.press('Escape')
  }
})
