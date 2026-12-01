import { expect, test } from '@playwright/test'
import { openScoreSettings, selectNotationMode } from './score-settings'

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

test('desktop pages fit the remaining height, center each row and respond to resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  for (const [rows, pages] of [[30, 2]]) {
    await page.goto(`/scores/local-pages-${rows}`)
    const paper = page.locator('.score-paper')
    await expect(paper).toHaveAttribute('data-viewport-paged', 'true')
    await expect(paper.locator('.score-page-sheet')).toHaveCount(pages!)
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
  }
})

test('continuous staff reading stays at natural size and only shrinks on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/scores/local-pages-1')
  await selectNotationMode(page, '五线谱')
  await openScoreSettings(page)
  await page.getByRole('switch', { name: '分页', exact: true }).click()
  await page.keyboard.press('Escape')
  const paper = page.locator('.score-paper')
  const svg = paper.locator(':scope > svg')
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

test.describe('touchscreen page wrapping', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('iPad mini landscape places two pages side by side and narrow screens wrap them', async ({ page }) => {
    await page.setViewportSize({ width: 1133, height: 744 })
    await page.goto('/scores/local-pages-30')
    const paper = page.locator('.score-paper')
    await expect(paper).toHaveAttribute('data-viewport-paged', 'true')
    await expect(paper.locator('.score-page-sheet')).toHaveCount(2)
    for (const [width, height, sideBySide] of [[1133, 744, true], [744, 1133, false]] as const) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => paper.evaluate(element => {
        const sheets = [...element.querySelectorAll('.score-page-sheet')].map(sheet => sheet.getBoundingClientRect())
        return { sideBySide: Math.abs(sheets[0]!.y - sheets[1]!.y) < 1,
          noOverlap: sheets[1]!.x >= sheets[0]!.right || sheets[1]!.y >= sheets[0]!.bottom,
          noOverflow: document.documentElement.scrollWidth <= innerWidth }
      })).toEqual({ sideBySide, noOverlap: true, noOverflow: true })
    }
  })
})
