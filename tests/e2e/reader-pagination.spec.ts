import { waitForMount } from './page-ready'
import { openScoreSettings, selectNotationMode } from './score-settings'
import { expect, test } from './fixtures'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:render-mode', 'paged')
    localStorage.setItem('m3n:local-scores', JSON.stringify([1, 30].map(rows => ({
      id: `local-pages-${rows}`,
      source: '{title="Page layout"}{4/4}\nN: ' + Array.from({ length: rows }, (_, index) => `${index ? '{br}' : ''}1 2 3 4${index === rows - 1 ? ' |||' : ' |'}`).join(' '),
      createdAt: '2026-11-16T00:00:00Z',
    }))))
  })
})

test('desktop pages use the available width and wrap in a narrower window', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1350 })
  await page.goto('/local-pages-30', { waitUntil: 'domcontentloaded' })
  const sheets = page.locator('.score-paper .score-page-sheet')
  await waitForMount(page, '.score-paper .score-page-sheet')
  await expect(sheets).toHaveCount(2)
  const sameRow = () => sheets.evaluateAll(([first, second]) =>
    Math.abs(first!.getBoundingClientRect().top - second!.getBoundingClientRect().top) < 1,
  )
  await expect.poll(sameRow).toBe(true)
  await page.setViewportSize({ width: 1280, height: 1350 })
  await expect.poll(sameRow).toBe(false)
})

test('compact reading defaults off, preserves its choice and reselects both notation layouts', async ({ page }) => {
  await page.goto('/local-pages-1', { waitUntil: 'domcontentloaded' })
  const paper = page.locator('.score-paper')
  await waitForMount(page, '.score-paper .score-page-sheet')
  await expect(paper).toHaveAttribute('data-compact-layout', 'false')
  await openScoreSettings(page)
  await expect(page.getByRole('button', { name: '阅读设置', exact: true }).locator('.nav-action-label')).toBeVisible()
  const toggle = page.getByRole('switch', { name: '小字号', exact: true })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(paper).toHaveAttribute('data-compact-layout', 'true')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('m3n:compact-layout'))).toBe('1')
  await page.keyboard.press('Escape')
  for (const notation of ['五线谱', '首调'] as const) {
    await selectNotationMode(page, notation)
    await expect(paper).not.toHaveAttribute('aria-busy', 'true')
    const svg = paper.locator('.score-page-sheet > svg').first()
    await expect(svg).toBeVisible()
    await svg.evaluate(node => node.setAttribute('data-before-density-change', 'true'))
    await openScoreSettings(page)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await expect(paper.locator('[data-before-density-change]')).toHaveCount(0)
    await expect(paper).not.toHaveAttribute('aria-busy', 'true')
    const width = Number(await paper.getAttribute('data-selected-width'))
    expect(width).toBeGreaterThanOrEqual(540)
    expect(width).toBeLessThanOrEqual(640)
    expect(width % 10).toBe(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
  }
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper .score-page-sheet')
  await expect(paper).toHaveAttribute('data-compact-layout', 'true')
  await openScoreSettings(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
})

test.describe('viewport pagination', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('pages fit and center when resized, including with safe-area insets', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/local-pages-30', { waitUntil: 'domcontentloaded' })
    const paper = page.locator('.score-paper')
    await waitForMount(page, '.score-paper .score-page-sheet')
    await expect(paper).toHaveAttribute('data-viewport-paged', 'true')
    await expect(paper.locator('.score-page-sheet')).toHaveCount(2)
    for (const height of [900, 720, 1000]) {
      await page.setViewportSize({ width: 1280, height })
      await expect.poll(() => paper.evaluate(element => {
        const sheets = [...element.querySelectorAll('.score-page-sheet')].map(sheet => sheet.getBoundingClientRect())
        const bounds = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const availableWidth = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        const gap = parseFloat(style.columnGap)
        const shouldShareRow = sheets.reduce((sum, sheet) => sum + sheet.width, 0) + gap * (sheets.length - 1) <= availableWidth + 1
        const rows = sheets.reduce<DOMRect[][]>((groups, sheet) => {
          const row = groups.find(group => Math.abs(group[0]!.top - sheet.top) < 1)
          if (row) row.push(sheet)
          else groups.push([sheet])
          return groups
        }, [])
        return {
          firstRowFits: rows[0]!.every(sheet => sheet.top >= 0 && sheet.bottom <= innerHeight),
          wholePages: sheets.every(sheet => Math.abs(sheet.height / sheet.width - 300.7419354839 / 210) < 0.001),
          wrappingMatchesSpace: (rows.length === 1) === shouldShareRow,
          centered: rows.every(row => Math.abs((row[0]!.left + row.at(-1)!.right) / 2 - (bounds.left + bounds.right) / 2) < 1),
          scrollingMatchesRows: (document.documentElement.scrollHeight > innerHeight + 1) === (rows.length > 1),
          horizontalScroll: document.documentElement.scrollWidth > innerWidth,
          compactTransportGap: document.querySelector('.control-transport')!.getBoundingClientRect().top - Math.max(...rows[0]!.map(sheet => sheet.bottom)) <= 12,
        }
      }), { intervals: [20, 40, 80, 100] }).toEqual({ firstRowFits: true, wholePages: true, wrappingMatchesSpace: true, centered: true, scrollingMatchesRows: true, horizontalScroll: false, compactTransportGap: true })
    }
    for (const [width, height, sideBySide] of [[1133, 744, true], [744, 1133, false]] as const) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => paper.evaluate(element => {
        const sheets = [...element.querySelectorAll('.score-page-sheet')].map(sheet => sheet.getBoundingClientRect())
        return { sideBySide: Math.abs(sheets[0]!.y - sheets[1]!.y) < 1,
          noOverlap: sheets[1]!.x >= sheets[0]!.right || sheets[1]!.y >= sheets[0]!.bottom,
          noOverflow: document.documentElement.scrollWidth <= innerWidth }
      }), { intervals: [20, 40, 80, 100] }).toEqual({ sideBySide, noOverlap: true, noOverflow: true })
    }
    await page.setViewportSize({ width: 1133, height: 744 })
    const header = page.locator('.reader-top-nav')
    const transport = page.locator('.control-transport')
    for (const [top, bottom] of [[24, 20], [0, 0]]) {
      await page.evaluate(({ top, bottom }) => {
        document.documentElement.style.setProperty('--ui-safe-top', `${top}px`)
        document.documentElement.style.setProperty('--ui-safe-bottom', `${bottom}px`)
        scrollTo(0, 0)
      }, { top, bottom })
      const space = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize) / 3)
      await expect.poll(async () => (await header.boundingBox())!.y, { intervals: [20, 40, 80, 100] }).toBe(Math.max(space, top))
      await expect.poll(async () => 744 - (await transport.boundingBox())!.y - (await transport.boundingBox())!.height, { intervals: [20, 40, 80, 100] }).toBeCloseTo(Math.max(space * 2, bottom), 1)
      // CSS variables update the controls before the observer refits the paper.
      await expect.poll(() => paper.evaluate((element, top) => {
        const sheet = element.querySelector('.score-page-sheet')!.getBoundingClientRect()
        const transport = document.querySelector('.control-transport')!.getBoundingClientRect()
        return Math.max(top - sheet.top, sheet.bottom - transport.top)
      }, top), { message: `first page stays between safe top (${top}px) and transport`, intervals: [20, 40, 80] }).toBeLessThanOrEqual(0)
      // Zero-inset menus use the same positioning covered by reader-layout.
      // Keep the dynamic inset reset checks here without repeating every menu.
      if (top === 0) continue
      await openScoreSettings(page)
      const reading = page.getByRole('dialog', { name: '阅读设置', exact: true })
      expect((await reading.boundingBox())!.y).toBeGreaterThanOrEqual((await header.boundingBox())!.y + (await header.boundingBox())!.height)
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
})
