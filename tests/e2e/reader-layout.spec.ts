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
  await expect(header.locator('button')).toHaveCount(5)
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
  await openScoreSettings(page)
  const more = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
  await expect(more.getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await expect(more.getByRole('link', { name: '编辑', exact: true })).toHaveAttribute('href', '/editor/local-reader-layout')
  await expect(more.getByRole('link', { name: '回到主页', exact: true })).toHaveAttribute('href', '/')
  await expect(more.getByRole('link', { name: '回到谱集', exact: true })).toHaveAttribute('href', '/scores')
  await page.keyboard.press('Escape')
  await expect(more).not.toBeVisible()
  await openScoreSettings(page)
  const reading = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
  await expect(reading.getByRole('spinbutton', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(header.getByRole('button', { name: '谱式，当前简谱', exact: true }).locator('svg')).toBeVisible()
  await expect(reading.getByRole('switch')).toHaveCount(0)
  expect(await reading.locator('a').allTextContents()).toEqual(['编辑', '回到谱集', '回到主页'])
  await page.keyboard.press('Escape')
  for (const toggle of [pagination, header.getByRole('switch', { name: '小节号', exact: true })]) {
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(await toggle.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color, line: getComputedStyle(element, '::after').opacity }))).toEqual({ background: 'rgba(0, 0, 0, 0)', color: 'rgb(23, 110, 110)', line: '1' })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await page.mouse.move(0, 0)
    expect(await toggle.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
    expect(await toggle.evaluate(element => getComputedStyle(element, '::after').opacity)).toBe('0')
  }
  await openScoreSettings(page)
  await expect(reading.getByRole('button', { name: /^选择音色/ })).toHaveCount(0)
  await expect(more).toBeVisible()
  await expect(page.getByRole('dialog', { name: '阅读设置', exact: true })).toHaveCount(0)
  for (const notation of ['五线谱', '简谱'] as const) {
    await selectNotationMode(page, notation)
    await expect(page.locator('.score-paper')).toHaveAttribute('data-notation', notation === '五线谱' ? 'staff' : 'numbered')
    await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
  }
  await page.keyboard.press('Escape')
  await openScoreSettings(page, 'playback')
  const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
  await expect(playback.getByRole('button', { name: /^选择音色/ })).toBeVisible()
  await expect(playback.getByRole('button', { name: /^移调/ })).toHaveText(/移调/)
  await expect(playback.getByRole('switch', { name: '节拍器', exact: true })).toBeVisible()
  await expect(playback.getByRole('slider', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(playback.getByRole('switch', { name: '分页', exact: true })).toHaveCount(0)
  await expect(playback.locator('.control-settings-header')).toHaveCount(0)
  await expect(playback.getByRole('button', { name: '降低播放速度', exact: true })).toHaveCount(0)
  await expect(playback.getByRole('button', { name: '提高播放速度', exact: true })).toHaveCount(0)
  await playback.getByRole('slider', { name: '播放速度', exact: true }).fill('137')
  await expect(playback.getByRole('slider', { name: '播放速度', exact: true })).toHaveAttribute('aria-valuetext', '137 BPM')
  expect(await playback.getByRole('button', { name: '还原速度', exact: true }).evaluate(element => getComputedStyle(element).borderTopColor)).toBe('rgba(0, 0, 0, 0)')
  await playback.getByRole('button', { name: '还原速度', exact: true }).click()
  await expect(playback.getByRole('slider', { name: '播放速度', exact: true })).toHaveAttribute('aria-valuetext', '60 BPM')
  expect((await playback.boundingBox())!.height).toBeLessThan(240)
  await page.keyboard.press('Escape')
  for (const width of [320, 390, 768, 1440]) {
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
    await openScoreSettings(page, 'playback')
    const menuBounds = (await playback.boundingBox())!
    expect(Math.abs(menuBounds.x - playerBounds.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(menuBounds.width - playerBounds.width)).toBeLessThanOrEqual(1)
    const actions = await playback.locator('.playback-options > button').all()
    expect(actions).toHaveLength(3)
    const boxes = await Promise.all(actions.map(action => action.boundingBox()))
    expect(Math.max(...boxes.map(box => box!.y)) - Math.min(...boxes.map(box => box!.y))).toBeLessThanOrEqual(1)
    expect(Math.max(...boxes.map(box => box!.height))).toBeLessThanOrEqual(48)
    await page.screenshot({ path: info.outputPath(`reader-playback-menu-${width}.png`) })
    await page.keyboard.press('Escape')
    const bottomMargin = await transport.evaluate(element => parseFloat(getComputedStyle(element.parentElement!).bottom))
    expect(Math.abs(844 - playerBounds.y - playerBounds.height - bottomMargin)).toBeLessThanOrEqual(1)
    expect(bottomMargin).toBeGreaterThanOrEqual(6)
    expect(bottomMargin).toBeLessThanOrEqual(12)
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
    await page.screenshot({ path: info.outputPath(`reader-immersive-${width}.png`) })
    await exit.click()
    await expect(transport).toBeVisible()
    if (width === 1440) expect((await transport.boundingBox())!.width).toBeLessThanOrEqual(460)
    await page.screenshot({ path: info.outputPath(`reader-layout-${width}.png`) })
  }
})

test.describe('touch targets', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } })
  test('keeps main 44px targets, a visible title and six beats in one row on a narrow phone', async ({ page }, info) => {
    const buttons = page.locator('.reader-top-nav button, .reader-back, .reader-immersion-toggle, .control-transport button')
    for (const button of await buttons.all()) {
      const bounds = (await button.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
    }
    const title = (await page.locator('.reader-title').boundingBox())!
    const actions = (await page.locator('.score-reader-actions').boundingBox())!
    expect(title.width).toBeGreaterThan(40)
    expect(await page.locator('.score-reader-actions').evaluate(element => getComputedStyle(element).gap)).toBe('2px')
    expect(title.y + title.height).toBeLessThanOrEqual(actions.y)
    await openScoreSettings(page)
    const reading = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
    await expect(reading).toBeVisible()
    const bounds = (await reading.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(9)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(311)
    await page.screenshot({ path: info.outputPath('reader-menu-phone.png') })
    await page.keyboard.press('Escape')
    await openScoreSettings(page, 'playback')
    const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
    const bar = (await page.locator('.control-transport').boundingBox())!
    const panel = (await playback.boundingBox())!
    expect(Math.abs(panel.width - bar.width)).toBeLessThanOrEqual(1)
    for (const button of await playback.locator('.playback-options > button').all()) {
      const box = (await button.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeLessThanOrEqual(48)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
    await page.screenshot({ path: info.outputPath('reader-playback-phone.png') })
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
    await page.screenshot({ path: info.outputPath('reader-metronome-six-phone.png') })
  })
})

test('home and library share the flat navigation style and side margins', async ({ page }, info) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/', '/scores']) {
      await page.goto(path)
      const header = page.locator('.top-nav')
      await expect(header).toBeVisible()
      await expect(header.getByRole('link', { name: '乐谱库', exact: true })).toHaveCount(path === '/scores' ? 0 : 1)
      expect(await header.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
      expect(await header.evaluate(element => element.getBoundingClientRect().height - parseFloat(getComputedStyle(element.querySelector('nav a, nav button')!).minHeight))).toBeLessThanOrEqual(1)
      for (const action of await header.locator('nav a, nav button').all()) {
        const style = await action.evaluate(element => ({ shadow: getComputedStyle(element).boxShadow, border: getComputedStyle(element).borderTopColor }))
        expect(style.shadow).toBe('none')
        expect(style.border).toBe('rgba(0, 0, 0, 0)')
      }
      const bounds = (await header.boundingBox())!
      const content = (await page.locator(path === '/' ? '.hero' : '.score-library').boundingBox())!
      expect(Math.abs(bounds.x - content.x)).toBeLessThan(1)
      expect(Math.abs(bounds.width - content.width)).toBeLessThan(1)
      expect(bounds.x).toBeGreaterThanOrEqual(9)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 9)
      await page.screenshot({ path: info.outputPath(`${path === '/' ? 'home' : 'library'}-header-${width}.png`) })
    }
  }
})

test('desktop playback settings align with the bar when a scrollbar gutter is reserved', async ({ page }) => {
  await page.addStyleTag({ content: 'html { scrollbar-gutter: stable; } body { min-height: 200vh; }' })
  for (const width of [960, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await openScoreSettings(page, 'playback')
    const bar = (await page.locator('.control-transport').boundingBox())!
    const popup = (await page.getByRole('dialog', { name: '播放设置', exact: true }).boundingBox())!
    expect(Math.abs(popup.x - bar.x)).toBeLessThan(1)
    expect(Math.abs(popup.width - bar.width)).toBeLessThan(1)
    expect(popup.y + popup.height).toBeLessThan(bar.y)
    await page.keyboard.press('Escape')
  }
})


test('reader metronome dropdown stays compact and switches cleanly with More', async ({ page }, info) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: '节拍器', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '节拍器设置', exact: true })
    const bounds = (await dialog.boundingBox())!
    expect(bounds.width).toBeLessThanOrEqual(280)
    expect(bounds.y).toBeLessThan(100)
    expect(bounds.x).toBeGreaterThanOrEqual(9)
    await expect(dialog).toHaveAttribute('popover', 'auto')
    await expect(dialog.getByText('每日记录', { exact: true })).toHaveCount(0)
    await expect(dialog.locator('.metronome-slider')).toHaveText('')
    expect(bounds.height).toBeLessThan(540)
    const step = (await dialog.getByRole('button', { name: '速度增加 1 BPM', exact: true }).boundingBox())!
    expect(step.height).toBeLessThanOrEqual(48)
    const bpm = Number(await dialog.getByLabel('当前速度').textContent())
    await dialog.getByRole('button', { name: '速度增加 1 BPM', exact: true }).click()
    await expect(dialog.getByLabel('当前速度')).toHaveText(String(bpm + 1))
    await page.screenshot({ path: info.outputPath(`compact-metronome-${width}.png`) })
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('dialog', { name: '更多乐谱操作', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '节拍器', exact: true }).click()
    await page.mouse.click(5, 600)
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('button', { name: '节拍器', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await openScoreSettings(page, 'playback')
    await page.screenshot({ path: info.outputPath(`compact-playback-${width}.png`) })
    await page.keyboard.press('Escape')
  }
})

for (const touch of [false, true]) {
  test.describe(`immersion alignment (${touch ? 'touch' : 'mouse'})`, () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: { width: 390, height: 844 } })
    test('keeps the corner control aligned with the score in both reading modes', async ({ page }) => {
      const offset = () => page.evaluate(() => {
        const button = document.querySelector('.reader-immersion-toggle')!.getBoundingClientRect()
        const paper = document.querySelector('.score-paper')!.getBoundingClientRect()
        return button.top - paper.top
      })
      for (const paged of [false, true]) {
        if (paged) {
          await openScoreSettings(page)
          await page.getByRole('switch', { name: '分页', exact: true }).click()
          await page.keyboard.press('Escape')
          await expect(page.locator('.score-paper')).toHaveAttribute('data-viewport-paged', 'true')
        }
        await page.evaluate(() => scrollTo(0, 0))
        await expect.poll(offset).toBeCloseTo(0, 0)
        for (let cycle = 0; cycle < 2; cycle++) {
          await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
          await expect.poll(offset).toBeCloseTo(0, 0)
          await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
          await expect.poll(offset).toBeCloseTo(0, 0)
        }
      }
    })
  })
}

test('playback speed preserves the original tempo and never redraws either notation', async ({ page }) => {
  const paper = page.locator('.score-paper')
  for (const notation of ['简谱', '五线谱'] as const) {
    await selectNotationMode(page, notation)
    for (const paged of [false, true]) {
      await openScoreSettings(page)
      const pagination = page.getByRole('switch', { name: '分页', exact: true })
      if ((await pagination.getAttribute('aria-checked')) !== String(paged)) await pagination.click()
      await page.keyboard.press('Escape')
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
      await page.keyboard.press('Escape')
    }
  }
})


test('reader More links return to the collection and homepage', async ({ page }) => {
  await openScoreSettings(page)
  await page.getByRole('link', { name: '回到谱集', exact: true }).click()
  await expect(page).toHaveURL(/\/scores$/)
  await page.goto('/scores/local-reader-layout')
  await openScoreSettings(page)
  await page.getByRole('link', { name: '回到主页', exact: true }).click()
  await expect(page).toHaveURL('/')
})
