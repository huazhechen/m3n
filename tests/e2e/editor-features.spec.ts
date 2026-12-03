import { test, expect } from './fixtures'
import { waitForEditor } from './editor-state'
import { waitForMount } from './page-ready'

test('editor provides highlighting, completions, diagnostic navigation, keyboard resizing and worker analysis across IME composition', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('m3n:draft:new', JSON.stringify({
    source: '{key=C}{4/4}\nN: (1 2) 3 4 5 6 |||', updatedAt: '2026-01-01',
  })))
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
  await expect.poll(() => page.workers().length).toBe(1)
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
  await expect(input).toContainText('{title="完成输入"}')
  await expect(paper).toContainText('完成输入')
  await expect(page.getByRole('status', { name: '乐谱分析状态' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeEnabled()
  expect(page.workers()).toHaveLength(1)
})
