import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'
import type { Page } from '@playwright/test'
import { checkReaderMetronome } from './reader-metronome-check'
import { openScoreSettings, selectNotationMode } from './score-settings'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } })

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
  const home = header.getByRole('link', { name: '谱间', exact: true })
  const buttons = page.locator('.reader-top-nav button, .reader-top-nav .brand-mark, .reader-immersion-toggle, .control-transport button')
  for (const button of await buttons.all()) {
    const bounds = (await button.boundingBox())!
    expect(bounds.width).toBeGreaterThanOrEqual(44)
    expect(bounds.height).toBeGreaterThanOrEqual(44)
  }
  await expect(page.locator('.reader-title')).toHaveCount(0)
  const headerBounds = (await page.locator('.reader-top-nav').boundingBox())!
  const actions = (await page.locator('.score-reader-actions').boundingBox())!
  const homeBounds = (await home.boundingBox())!
  expect(headerBounds.height).toBeLessThanOrEqual(46)
  expect(homeBounds.x + homeBounds.width).toBeLessThanOrEqual(actions.x)
  expect(actions.y).toBeGreaterThanOrEqual(headerBounds.y)
  expect(actions.y + actions.height).toBeLessThanOrEqual(headerBounds.y + headerBounds.height)

  await expect(home).toHaveAttribute('href', '/')
  await expect(home.locator('img')).toBeVisible()
  await expect(header.locator('button')).toHaveCount(4)
  const readingButton = header.getByRole('button', { name: '阅读设置', exact: true })
  await expect(readingButton.locator('svg')).toBeVisible()
  await expect(readingButton.locator('.nav-action-label')).toHaveText('阅读')
  await expect(readingButton.locator('.nav-action-label')).toBeHidden()
  expect(await header.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(['演奏', '导出 PNG', '节拍器', '阅读设置'])
  expect(await header.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  for (const button of await header.getByRole('button').all()) expect(await button.evaluate(element => getComputedStyle(element).boxShadow)).toBe('none')
  await expect(header.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
  await expect(transport.getByRole('button', { name: '沉浸浏览', exact: true })).toHaveCount(0)
  await openScoreSettings(page)
  const readingBounds = (await page.getByRole('dialog', { name: '阅读设置', exact: true }).boundingBox())!
  expect(readingBounds.x).toBeGreaterThanOrEqual(9)
  expect(readingBounds.x + readingBounds.width).toBeLessThanOrEqual(311)
  const pagination = page.getByRole('dialog', { name: '阅读设置', exact: true }).getByRole('switch', { name: '分页', exact: true })
  await expect(pagination).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('dialog', { name: '更多选项', exact: true })).toHaveCount(0)
  await expect(header.getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '编辑', exact: true })).toHaveCount(0)
  await header.getByRole('button', { name: '节拍器', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '阅读设置', exact: true })).toBeHidden()
  await expect(readingButton).toHaveAttribute('aria-expanded', 'false')
  await openScoreSettings(page)
  await expect(page.getByRole('dialog', { name: '节拍器设置', exact: true })).toBeHidden()
  const reading = page.getByRole('dialog', { name: '阅读设置', exact: true })
  await expect(reading.getByRole('spinbutton', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(reading.getByRole('group', { name: '谱式', exact: true }).getByRole('radio')).toHaveCount(3)
  await expect(reading.getByRole('radio', { name: '首调', exact: true })).toBeChecked()
  expect(await reading.getByRole('switch').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(['分页', '小字号', '屏幕常亮', '音级颜色', '小节号'])
  await expect(reading.locator('hr, a')).toHaveCount(0)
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
  await expect(reading).toBeVisible()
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
  const bar = (await page.locator('.control-transport').boundingBox())!
  const panel = (await playback.boundingBox())!
  expect(Math.abs(panel.width - bar.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(panel.x - bar.x)).toBeLessThanOrEqual(1)
  const options = await playback.locator('.playback-options > button').all()
  expect(options).toHaveLength(5)
  await expect(playback.getByRole('switch', { name: '和弦伴奏', exact: true })).toBeVisible()
  const boxes = await Promise.all(options.map(option => option.boundingBox()))
  expect(Math.max(...boxes.map(box => box!.y)) - Math.min(...boxes.map(box => box!.y))).toBeLessThanOrEqual(1)
  await expect(playback.getByRole('switch', { name: '力度', exact: true })).toHaveText('力度')
  for (const option of options) {
    expect(await option.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
  for (const box of boxes) {
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeLessThanOrEqual(48)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }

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
  const continuousSvg = paper.locator(':scope > svg')
  await expect(continuousSvg).toHaveAttribute('width', '600')
  const comfortableGeometry = await continuousSvg.evaluate(svg => ({ width: svg.getBoundingClientRect().width, logical: (svg as SVGSVGElement).viewBox.baseVal.width }))
  await openScoreSettings(page)
  await page.getByRole('switch', { name: '小字号', exact: true }).click()
  await expect(continuousSvg).toHaveAttribute('width', '640')
  const compactGeometry = await continuousSvg.evaluate(svg => ({ width: svg.getBoundingClientRect().width, logical: (svg as SVGSVGElement).viewBox.baseVal.width }))
  expect(Math.abs(comfortableGeometry.width - compactGeometry.width)).toBeLessThan(.1)
  expect((comfortableGeometry.width / comfortableGeometry.logical) / (compactGeometry.width / compactGeometry.logical)).toBeCloseTo(640 / 600, 4)
  await page.getByRole('switch', { name: '小字号', exact: true }).click()
  await expect(continuousSvg).toHaveAttribute('width', '600')
  await page.keyboard.press('Escape')
  await continuousSvg.evaluate(svg => Reflect.set(window, 'continuousScoreSvg', svg))
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => paper.evaluate(element => {
      const svg = element.querySelector(':scope > svg')!
      const bounds = svg.getBoundingClientRect(), canvas = element.getBoundingClientRect()
      const expectedCanvas = Math.min(720 * 1.08, element.parentElement!.clientWidth)
      return Math.abs(bounds.width - expectedCanvas / 1.08) < .1
        && Math.abs(canvas.width - expectedCanvas) < .1
        && Math.abs(canvas.x + canvas.width / 2 - innerWidth / 2) < 1
        && svg === Reflect.get(window, 'continuousScoreSvg')
    }), { intervals: [20, 40, 80, 100] }).toBe(true)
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
    await expect(header.getByRole('button', { name: '导出 PNG', exact: true })).not.toBeVisible()
    await expect(readingButton).not.toBeVisible()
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
    await checkReaderMetronome(page)
  }
  const naturalWidth = (await continuousSvg.boundingBox())!.width
  await page.setViewportSize({ width: 1440, height: 600 })
  await expect.poll(async () => (await continuousSvg.boundingBox())!.width, { intervals: [20, 40, 80, 100] }).toBe(naturalWidth)
  await checkZoomReset(page)
  const readerLogo = await home.locator('img').boundingBox()
  await home.tap()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('searchbox', { name: '搜索乐谱' })).toBeVisible()
  expect(await page.locator('.library-page-header .brand-mark img').boundingBox()).toEqual(readerLogo)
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

test('measure numbers toggle in place in both notations', async ({ page }) => {
  const paper = page.locator('.score-paper')
  for (const [label, selector] of [['首调', '[data-m3n-measure-number]'], ['五线谱', 'g.mNum']] as const) {
    await selectNotationMode(page, label)
    const number = paper.locator(selector).first()
    await expect(number).toHaveCount(1)
    await expect(number).toBeHidden()
    await expect(paper).not.toHaveAttribute('aria-busy', 'true')
    const svg = paper.locator('svg').first()
    await svg.evaluate(element => element.setAttribute('data-layout-sentinel', 'true'))
    await openScoreSettings(page)
    const toggle = page.getByRole('switch', { name: '小节号', exact: true })
    await toggle.click()
    await expect(number).toBeVisible()
    await toggle.click()
    await expect(number).toBeHidden()
    await expect(svg).toHaveAttribute('data-layout-sentinel', 'true')
  }
})


test('notation menu switches immediately, keeps one selection and restores fixed-do after refresh', async ({ page }) => {
  const paper = page.locator('.score-paper')
  await openScoreSettings(page)
  const menu = page.getByRole('dialog', { name: '阅读设置', exact: true })
  const group = menu.getByRole('group', { name: '谱式', exact: true })
  expect(await group.getByRole('radio').evaluateAll(nodes => nodes.map(node => node.getAttribute('value')))).toEqual(['staff', 'movable', 'fixed'])
  const bounds = await group.locator('label').evaluateAll(nodes => nodes.map(node => {
    const rect = node.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }))
  expect(new Set(bounds.map(box => box.y)).size).toBe(1)
  for (const box of bounds) { expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44) }
  await group.getByRole('radio', { name: '固定调', exact: true }).check()
  await expect(menu).toBeVisible()
  await expect(group.getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(group.getByRole('radio', { name: '固定调', exact: true })).toBeChecked()
  await expect(paper).toHaveAttribute('data-notation-mode', 'fixed')
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  // Native radio navigation offers the other two choices without closing the menu.
  await group.getByRole('radio', { name: '固定调', exact: true }).press('ArrowLeft')
  await expect(group.getByRole('radio', { name: '首调', exact: true })).toBeChecked()
  await group.getByRole('radio', { name: '固定调', exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  await expect(paper).toHaveAttribute('data-notation-mode', 'fixed')
  await openScoreSettings(page)
  await expect(group.getByRole('radio', { name: '固定调', exact: true })).toBeChecked()
  await page.locator('.brand-mark').click()
  await expect(menu).toHaveCount(0)
})

test('reading settings dismiss and switch panels without native popover support', async ({ page }) => {
  await page.addInitScript(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover
    delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  const button = page.getByRole('button', { name: '阅读设置', exact: true })
  const reading = page.getByRole('dialog', { name: '阅读设置', exact: true })
  await button.click()
  await expect(reading).toHaveAttribute('data-popover-fallback', '')
  await expect(reading).toBeVisible()
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  await reading.getByRole('switch', { name: '小节号', exact: true }).click()
  await expect(reading).toBeVisible()
  await page.getByRole('button', { name: '节拍器', exact: true }).click()
  await expect(reading).toBeHidden()
  const metronome = page.getByRole('dialog', { name: '节拍器设置', exact: true })
  await expect(metronome).toBeVisible()
  await button.click()
  await expect(metronome).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(reading).toBeHidden()
  await expect(button).toBeFocused()
  await button.click()
  await page.mouse.click(5, 500)
  await expect(reading).toBeHidden()
  await button.click()
  // The panel overlaps the score corner; keyboard activation also verifies
  // that entering immersion closes an already open reading panel.
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(reading).toBeHidden()
})
