import { waitForMount } from './page-ready'
import { openScoreSettings } from './score-settings'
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

test.describe('viewport pagination', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('pages fit and center when resized, including with safe-area insets', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/scores/local-pages-30', { waitUntil: 'domcontentloaded' })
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
      })).toEqual({ firstRowFits: true, wholePages: true, wrappingMatchesSpace: true, centered: true, scrollingMatchesRows: true, horizontalScroll: false, compactTransportGap: true })
    }
    for (const [width, height, sideBySide] of [[1133, 744, true], [744, 1133, false]] as const) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => paper.evaluate(element => {
        const sheets = [...element.querySelectorAll('.score-page-sheet')].map(sheet => sheet.getBoundingClientRect())
        return { sideBySide: Math.abs(sheets[0]!.y - sheets[1]!.y) < 1,
          noOverlap: sheets[1]!.x >= sheets[0]!.right || sheets[1]!.y >= sheets[0]!.bottom,
          noOverflow: document.documentElement.scrollWidth <= innerWidth }
      })).toEqual({ sideBySide, noOverlap: true, noOverflow: true })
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
      await expect.poll(async () => (await header.boundingBox())!.y).toBe(Math.max(space, top))
      await expect.poll(async () => 744 - (await transport.boundingBox())!.y - (await transport.boundingBox())!.height).toBeCloseTo(Math.max(space * 2, bottom), 1)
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
})

test('continuous staff reading stays at natural size and only shrinks on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('m3n:notation-mode', 'staff')
    localStorage.setItem('m3n:render-mode', 'continuous')
  })
  await page.goto('/scores/local-pages-1', { waitUntil: 'domcontentloaded' })
  const paper = page.locator('.score-paper')
  const svg = paper.locator(':scope > svg')
  await waitForMount(page, '.score-paper > svg')
  await expect(svg).toHaveAttribute('width', '640')
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => Reflect.set(window, 'continuousScoreSvg', document.querySelector('.score-paper > svg')))
  for (const [width, height] of [[1280, 900], [1280, 600], [320, 844]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => paper.evaluate(element => {
      const score = element.querySelector(':scope > svg')!
      const bounds = score.getBoundingClientRect()
      const canvas = element.getBoundingClientRect()
      const available = element.parentElement!.clientWidth
      const expectedCanvas = Math.min(640 * 1.08, available)
      return {
        naturalOrFit: Math.abs(bounds.width - expectedCanvas / 1.08) < .1,
        includesMargins: Math.abs(canvas.width - expectedCanvas) < .1,
        centered: Math.abs(canvas.x + canvas.width / 2 - innerWidth / 2) < 1,
        noOverflow: document.documentElement.scrollWidth <= innerWidth,
        sameDrawing: score === Reflect.get(window, 'continuousScoreSvg'),
      }
    })).toEqual({ naturalOrFit: true, includesMargins: true, centered: true, noOverflow: true, sameDrawing: true })
  }
  await page.setViewportSize({ width: 1280, height: 900 })
})
