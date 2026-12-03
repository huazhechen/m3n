import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'
import type { Page } from '@playwright/test'
import { checkReaderMetronome } from './reader-metronome-check'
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
  await page.goto('/local-reader-layout', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
})

test('reader groups controls without overlap and changes speed without redrawing the staff score', async ({ page }) => {
  const paper = page.locator('.score-paper')
  const header = page.locator('.reader-top-nav')
  const transport = page.locator('.control-transport')
  const home = header.getByRole('link', { name: '乐谱库', exact: true })
  await expect(home).toHaveAttribute('href', '/')
  await expect(home.locator('img')).toBeVisible()
  await expect(header.locator('button')).toHaveCount(3)
  expect(await header.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  for (const button of await header.getByRole('button').all()) expect(await button.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  await expect(header.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
  await expect(transport.getByRole('button', { name: '沉浸浏览', exact: true })).toHaveCount(0)
  await openScoreSettings(page)
  const pagination = page.getByRole('dialog', { name: '更多选项', exact: true }).getByRole('switch', { name: '分页', exact: true })
  await expect(pagination).toHaveAttribute('aria-checked', 'false')
  const more = page.getByRole('dialog', { name: '更多选项', exact: true })
  await expect(more.getByRole('link', { name: '音阶', exact: true })).toHaveCount(0)
  await expect(more.getByRole('link', { name: '节拍器', exact: true })).toHaveCount(0)
  await expect(more.getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await expect(more.getByRole('link', { name: '编辑', exact: true })).toHaveAttribute('href', '/editor/local-reader-layout')
  await expect(more.getByRole('link', { name: '回到主页', exact: true })).toHaveAttribute('href', '/')
  const reading = page.getByRole('dialog', { name: '更多选项', exact: true })
  await expect(reading.getByRole('spinbutton', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(header.getByRole('button', { name: '谱式，当前简谱', exact: true }).locator('svg')).toBeVisible()
  expect(await reading.getByRole('switch').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(['分页', '屏幕常亮', '力度模式', '小节号'])
  await expect(reading.locator('hr')).toHaveCount(1)
  expect(await reading.locator('a').allTextContents()).toEqual(['编辑', '回到主页'])
  {
    const toggle = reading.getByRole('switch', { name: '小节号', exact: true })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(await toggle.evaluate(element => getComputedStyle(element, '::after').content)).toBe('"✓"')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await page.mouse.move(0, 0)
    expect(await toggle.evaluate(element => getComputedStyle(element, '::after').content)).toBe('""')
  }
  await openScoreSettings(page)
  await expect(reading.getByRole('button', { name: /^选择音色/ })).toHaveCount(0)
  await expect(more).toBeVisible()
  await expect(page.getByRole('dialog', { name: '阅读设置', exact: true })).toHaveCount(0)
  // Verify a speed change does not redraw the staff SVG.
  {
    const notation = '五线谱' as const
    await selectNotationMode(page, notation)
    await expect(paper).toHaveAttribute('data-notation', 'staff')
    await expect(paper).not.toHaveAttribute('aria-busy', 'true')
    await expect(paper.locator('svg').first()).toBeVisible()
    await openScoreSettings(page, 'playback')
    await page.evaluate(() => {
      const paper = document.querySelector('.score-paper')!
      const svg = paper.querySelector('svg')!
      const audit = { paper, svg, mutations: 0, observer: new MutationObserver(records => { audit.mutations += records.length }) }
      audit.observer.observe(paper, { subtree: true, childList: true, attributes: true, characterData: true })
      Reflect.set(window, 'playbackLayoutAudit', audit)
    })
    const settings = page.getByRole('dialog', { name: '播放设置', exact: true })
    const speed = settings.getByRole('slider', { name: '播放速度', exact: true })
    await speed.fill('137')
    await expect(speed).toHaveAttribute('aria-valuetext', '137 BPM')
    const scoreText = (await paper.locator('text').allTextContents()).join('')
    expect(scoreText).not.toContain('137')
    expect(scoreText).toContain('60')
    await expect(page.locator('.score-accessible-text')).toContainText('每分钟60拍')
    await settings.getByRole('button', { name: '还原速度', exact: true }).click()
    await expect(speed).toHaveAttribute('aria-valuetext', '60 BPM')
    const audit = await page.evaluate(async () => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const audit = Reflect.get(window, 'playbackLayoutAudit')
      audit.mutations += audit.observer.takeRecords().length
      audit.observer.disconnect()
      return { mutations: audit.mutations, sameSvg: audit.svg === audit.paper.querySelector('svg') }
    })
    expect(audit).toEqual({ mutations: 0, sameSvg: true })
  }
  const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
  await expect(playback.getByRole('button', { name: /^选择音色/ })).toBeVisible()
  await expect(playback.getByRole('button', { name: /^移调/ })).toHaveText(/移调/)
  await expect(playback.getByRole('switch', { name: '节拍器', exact: true })).toBeVisible()
  await expect(playback.getByRole('slider', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(playback.getByRole('switch', { name: '分页', exact: true })).toHaveCount(0)
  await expect(playback.locator('.control-settings-header')).toHaveCount(0)
  await expect(playback.getByRole('button', { name: '降低播放速度', exact: true })).toHaveCount(0)
  await expect(playback.getByRole('button', { name: '提高播放速度', exact: true })).toHaveCount(0)
  expect(await playback.getByRole('button', { name: '还原速度', exact: true }).evaluate(element => getComputedStyle(element).borderTopColor)).toBe('rgba(0, 0, 0, 0)')
  await expect(playback.getByRole('slider', { name: '播放速度', exact: true })).toHaveAttribute('aria-valuetext', '60 BPM')
  expect((await playback.boundingBox())!.height).toBeLessThan(240)
  await page.keyboard.press('Escape')
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (const bar of [header, transport]) {
      const bounds = (await bar.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(9)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 9)
    }
    if (width === 320 || width === 390) {
      const scoreBounds = (await page.locator('.score-reader').boundingBox())!
      expect(scoreBounds.x).toBe(9)
      expect(scoreBounds.width).toBe(width - 18)
    }
    const playerBounds = (await transport.boundingBox())!
    if (width === 1440) {
      await openScoreSettings(page, 'playback')
      const menuBounds = (await playback.boundingBox())!
      expect(Math.abs(menuBounds.x - playerBounds.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(menuBounds.width - playerBounds.width)).toBeLessThanOrEqual(1)
      await page.keyboard.press('Escape')
    }
    const bottomMargin = await transport.evaluate(element => parseFloat(getComputedStyle(element.parentElement!).bottom))
    expect(Math.abs(844 - playerBounds.y - playerBounds.height - bottomMargin)).toBeLessThanOrEqual(1)
    expect(bottomMargin).toBeGreaterThanOrEqual(6)
    expect(bottomMargin).toBeLessThanOrEqual(12)
    if (width === 1440) { expect((await transport.boundingBox())!.width).toBeLessThanOrEqual(460); continue }
    const immersion = page.locator('.score-reader').getByRole('button', { name: '沉浸浏览', exact: true })
    const before = (await immersion.boundingBox())!
    const paperBefore = (await page.locator('.score-paper').boundingBox())!
    await immersion.click()
    await expect(transport).not.toBeVisible()
    await expect(header.getByRole('button', { name: '更多', exact: true })).not.toBeVisible()
    const exit = page.locator('.score-reader').getByRole('button', { name: '退出沉浸浏览', exact: true })
    await expect(exit).toBeVisible()
    const after = (await exit.boundingBox())!
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1)
    const paperAfter = (await page.locator('.score-paper').boundingBox())!
    expect(Math.abs((after.y - paperAfter.y) - (before.y - paperBefore.y))).toBeLessThanOrEqual(1)
    await exit.hover()
    expect(await exit.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, opacity: getComputedStyle(element).opacity, iconOpacity: getComputedStyle(element.querySelector('svg')!).opacity }))).toEqual({ background: 'rgba(0, 0, 0, 0)', opacity: '1', iconOpacity: '1' })
    await exit.click()
    await expect(transport).toBeVisible()
  }
  await checkZoomReset(page)
  await checkReaderMetronome(page)
})

test.describe('touch targets', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } })
  test('keeps main 44px targets, a compact header and six beats in one row on a narrow phone', async ({ page }) => {
    const home = page.getByRole('link', { name: '乐谱库', exact: true })
    const buttons = page.locator('.reader-top-nav button, .reader-top-nav .brand-mark, .reader-immersion-toggle, .control-transport button')
    for (const button of await buttons.all()) {
      const bounds = (await button.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
    }
    await expect(page.locator('.reader-title')).toHaveCount(0)
    const header = (await page.locator('.reader-top-nav').boundingBox())!
    const actions = (await page.locator('.score-reader-actions').boundingBox())!
    const homeBounds = (await home.boundingBox())!
    expect(header.height).toBeLessThanOrEqual(46)
    expect(homeBounds.x + homeBounds.width).toBeLessThanOrEqual(actions.x)
    expect(actions.y).toBeGreaterThanOrEqual(header.y)
    expect(actions.y + actions.height).toBeLessThanOrEqual(header.y + header.height)
    await openScoreSettings(page)
    const reading = page.getByRole('dialog', { name: '更多选项', exact: true })
    await expect(reading).toBeVisible()
    const bounds = (await reading.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(9)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(311)
    await page.keyboard.press('Escape')
    await openScoreSettings(page, 'playback')
    const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
    const bar = (await page.locator('.control-transport').boundingBox())!
    const panel = (await playback.boundingBox())!
    expect(Math.abs(panel.width - bar.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(panel.x - bar.x)).toBeLessThanOrEqual(1)
    const options = await playback.locator('.playback-options > button').all()
    expect(options).toHaveLength(3)
    const boxes = await Promise.all(options.map(option => option.boundingBox()))
    expect(Math.max(...boxes.map(box => box!.y)) - Math.min(...boxes.map(box => box!.y))).toBeLessThanOrEqual(1)
    for (const box of boxes) {
      expect(box!.height).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeLessThanOrEqual(48)
      expect(box!.width).toBeGreaterThanOrEqual(44)
    }
    await page.getByRole('button', { name: '节拍器', exact: true }).click()
    const metronome = page.getByRole('dialog', { name: '节拍器设置', exact: true })
    expect((await metronome.boundingBox())!.width).toBeLessThanOrEqual(280)
    await metronome.getByRole('button', { name: '6 拍', exact: true }).click()
    const beats = await metronome.getByRole('group', { name: '每拍声音设置' }).getByRole('button').all()
    expect(beats).toHaveLength(6)
    const beatBoxes = await Promise.all(beats.map(beat => beat.boundingBox()))
    for (const box of beatBoxes) {
      expect(box!.width).toBeGreaterThanOrEqual(36)
      expect(box!.height).toBeGreaterThanOrEqual(44)
      expect(Math.abs(box!.y - beatBoxes[0]!.y)).toBeLessThanOrEqual(1)
    }
    await page.keyboard.press('Escape')
    const readerLogo = await home.locator('img').boundingBox()
    await home.tap()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('searchbox', { name: '搜索乐谱' })).toBeVisible()
    expect(await page.locator('.library-page-header .brand-mark img').boundingBox()).toEqual(readerLogo)
  })
})

async function checkZoomReset(page: Page) {
  const paper = page.locator('.score-paper')
  const reset = page.getByRole('button', { name: '恢复原始大小', exact: true })
  for (const [width, safeTop, immersive] of [[390, 24, false], [1440, 0, true]] as const) {
    await page.setViewportSize({ width, height: 850 })
    await page.evaluate(inset => document.documentElement.style.setProperty('--ui-safe-top', `${inset}px`), safeTop)
    if (immersive) await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
    await paper.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      element.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, clientX: bounds.x + 60, clientY: bounds.y + 60, bubbles: true, cancelable: true }))
    })
    await expect(reset).toBeVisible()
    for (const scroll of [0, 200]) {
      await page.evaluate(y => window.scrollTo(0, y), scroll)
      const bounds = (await reset.boundingBox())!
      const corner = (await page.locator('.reader-immersion-toggle').boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(9)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(corner.x)
      expect(bounds.y).toBeGreaterThanOrEqual(safeTop)
      if (!immersive) {
        const header = (await page.locator('.reader-top-nav').boundingBox())!
        expect(bounds.y).toBeGreaterThanOrEqual(header.y + header.height + 2)
      }
      // The upper edge must also receive pointer events, not hide under the header.
      expect(await reset.evaluate(element => {
        const r = element.getBoundingClientRect()
        return document.elementFromPoint(r.x + r.width / 2, r.y + 1) === element
      })).toBe(true)
    }
    await reset.click()
    await expect(reset).toHaveCount(0)
    if (immersive) await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  }
}
