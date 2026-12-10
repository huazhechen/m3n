import { test, expect } from './fixtures'
import { waitForEditor } from './editor-state'
import { selectNotationMode } from './score-settings'
import { waitForMount } from './page-ready'
import type { Page } from '@playwright/test'

test('editor provides highlighting, completions, diagnostic navigation, keyboard resizing and worker analysis across IME composition', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:draft:new', JSON.stringify({
      source: '{key=C}{4/4}\nN: (1 2) 3 4 5 6 |||', updatedAt: '2026-01-01',
    }))
    localStorage.setItem('m3n:render-mode', 'paged')
  })
  await page.goto('/editor', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.cm-content')
  const editor = page.getByRole('textbox', { name: 'M3N source', exact: true })
  await expect(page.locator('.cm-gutter.cm-lineNumbers')).toBeVisible()
  await expect(page.locator('.cm-content span').first()).toBeVisible()
  const diagnostic = page.locator('.diagnostic-link').filter({ hasText: '超出' }).first()
  await expect(diagnostic).toBeVisible()
  await diagnostic.click()
  await expect(editor).toBeFocused()
  const split = page.getByRole('separator', { name: '调整源码与预览宽度' })
  await split.focus(); await split.press('ArrowRight')
  await expect(split).toHaveAttribute('aria-valuenow', '55')
  await waitForEditor(page)
  await editor.press('Control+Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await editor.press('Control+Space')
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(page.getByRole('option', { name: 'key=C', exact: true })).toBeVisible()
  await editor.press('Escape')
  await editor.press('Control+End')
  await editor.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.cm-matchingBracket')).toHaveCount(2)

  const input = editor
  const paper = page.locator('.score-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  await expect(page.locator('.playback-loading-dialog[open]')).toHaveCount(0)
  const source = '{title="后台分析"}{4/4}\nN: 1 2 3 4 |||'
  await input.fill(source)
  await waitForEditor(page)
  await expect.poll(() => page.workers().length, { intervals: [20, 40, 80, 100] }).toBe(1)
  expect(page.workers()[0]!.url()).toMatch(/^blob:/)
  await expect(paper).toContainText('后台分析')
  await expect(paper.locator('svg').first()).toHaveAttribute('width', '720')
  await paper.locator('svg').first().evaluate(svg => svg.setAttribute('data-composition-preserved', 'true'))

  await input.dispatchEvent('compositionstart')
  await input.evaluate((editor, range) => {
    // Dispatch a document edit through CodeMirror while the IME is active.
    const view = Reflect.get(editor, 'cmTile').root.view as {
      dispatch: (transaction: { changes: { from: number; to: number; insert: string } }) => void
    }
    view.dispatch({ changes: { ...range, insert: '完成输入' } })
  }, { from: source.indexOf('后台分析'), to: source.indexOf('后台分析') + '后台分析'.length })
  await expect(page.getByRole('status', { name: '乐谱分析状态' })).toHaveText('正在输入…')
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeDisabled()
  // This negative assertion must outlast the 80 ms edit debounce.
  await page.waitForTimeout(160)
  await expect(paper).toContainText('后台分析')
  await expect(paper).not.toContainText('完成输入')
  await expect(paper.locator('svg[data-composition-preserved]')).toHaveCount(1)
  await input.dispatchEvent('compositionend')
  await waitForEditor(page)
  await expect(input).toContainText('{title="完成输入"}')
  await expect(paper).toContainText('完成输入')
  await expect(page.getByRole('status', { name: '乐谱分析状态' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeEnabled()
  expect(page.workers()).toHaveLength(1)
  await checkEditorReadingControls(page)
})

async function checkEditorReadingControls(page: Page) {
  const source = '{title="编辑阅读设置"}{key=C}{4/4}\nN: 1 2 3 4 | 4 3 2 1 |||\nL: 春风花开 | 山川明月'
  await page.getByRole('textbox', { name: 'M3N source', exact: true }).fill(source)
  await waitForEditor(page)
  const paper = page.locator('.score-paper')
  const input = page.getByRole('textbox', { name: 'M3N source', exact: true })
  const header = page.locator('.reader-top-nav')
  await expect(header.getByRole('button')).toHaveCount(2)
  await expect(header.getByRole('button', { name: '节拍器', exact: true })).toHaveCount(0)
  const more = page.getByRole('dialog', { name: '更多选项', exact: true })
  await header.getByRole('button', { name: '更多', exact: true }).click()
  await expect(more.getByRole('switch')).toHaveCount(0)
  await expect(more.getByRole('link', { name: '手册', exact: true })).toBeVisible()
  await expect(more.getByRole('link', { name: '指南', exact: true })).toBeVisible()
  expect(await more.getByRole('link').allTextContents()).toEqual(['指南', '手册', '回到主页'])
  await header.getByRole('button', { name: '阅读设置', exact: true }).click()
  await expect(more).toBeHidden()
  const reading = page.getByRole('dialog', { name: '阅读设置', exact: true })
  expect(await reading.getByRole('switch').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))))
    .toEqual(['屏幕常亮', '小节号', '歌词'])
  await expect(page.getByRole('button', { name: '还原原谱' })).toHaveCount(0)
  await reading.getByRole('switch', { name: '歌词', exact: true }).click()
  await expect(paper).toHaveAttribute('data-show-lyrics', 'false')
  await expect(paper.locator('.verse')).toHaveCount(0)
  await expect(input).toHaveText(source, { useInnerText: true })
  await reading.getByRole('switch', { name: '小节号', exact: true }).click()
  await expect(paper).toHaveAttribute('data-measure-numbers', 'true')
  await expect(reading.getByRole('button', { name: '乐谱宽度', exact: true })).toHaveCount(0)
  await expect(paper).toHaveAttribute('data-render-mode', 'continuous')
  expect(await page.evaluate(() => localStorage.getItem('m3n:render-mode'))).toBe('paged')
  await page.keyboard.press('Escape')
  await input.fill(source.replace('编辑阅读设置', '继续编辑'))
  await waitForEditor(page)
  await expect(paper).toContainText('继续编辑')
  await expect(paper.locator('svg').first()).toHaveAttribute('width', '720')

  await page.setViewportSize({ width: 320, height: 844 })
  await page.getByRole('tab', { name: '预览', exact: true }).click()
  await selectNotationMode(page, '五线谱')
  await expect(paper).toHaveAttribute('data-notation', 'staff')
  await expect(paper.locator('g.staff').first()).toBeVisible()
  await expect(paper).toHaveAttribute('data-render-mode', 'continuous')
  await expect(paper.locator('svg').first()).toHaveAttribute('width', '720')
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  const playback = page.getByRole('dialog', { name: '播放设置', exact: true })
  await expect(playback.getByRole('slider', { name: '播放速度' })).toBeVisible()
  await expect(playback.getByRole('switch', { name: '节拍器', exact: true })).toBeVisible()
  await expect(playback.getByRole('switch', { name: '力度模式', exact: true })).toBeVisible()
  await expect(playback.getByRole('button', { name: /^选择音色/ })).toBeVisible()
  await expect(playback.getByRole('button', { name: /^移调/ })).toBeVisible()
  await expect(playback.getByRole('switch', { name: '分页' })).toHaveCount(0)
  for (const element of [header, page.locator('.control-transport'), playback]) {
    const bounds = (await element.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(9)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(311)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
