import { capturePngTextRegions, assertPngTextPixels } from './png-text'
import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures'
import { openScoreSettings } from './score-settings'
import { waitForEditor } from './editor-state'

test('editor provides highlighting, completions, diagnostic navigation, keyboard resizing and worker analysis across IME composition', async ({ page }) => {
  await page.goto('/editor')
  await waitForEditor(page)
  const editor = page.getByRole('textbox', { name: 'M3N source', exact: true })
  await editor.fill('{4/4}\nN: 1 2 3 4 5 |||')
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
  await editor.fill('{key=C}{4/4}\nN: 1 2 3 4 |||')
  await waitForEditor(page)
  await editor.press('Control+Home')
  for (let index = 0; index < 4; index++) await editor.press('ArrowRight')
  await editor.press('Control+Space')
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(page.getByRole('option', { name: 'key=C', exact: true })).toBeVisible()
  await editor.fill('{4/4}\nN: (1 2) 3 4 5 |||')
  await waitForEditor(page)
  await editor.press('Home')
  for (let index = 0; index < 4; index++) await editor.press('ArrowRight')
  await expect(page.locator('.cm-matchingBracket')).toHaveCount(2)

  const input = page.getByLabel('M3N source')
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

test('mobile editor switches panes without losing input; catalog fills and filters the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/editor')
  await waitForEditor(page)
  const editor = page.getByRole('textbox', { name: 'M3N source', exact: true })
  await editor.fill('{title="手机试改"}{4/4}\nN: 1 2 3 4 |||')
  await page.getByRole('tab', { name: '预览', exact: true }).click()
  await expect(page.locator('.score-paper')).toContainText('手机试改')
  await expect(editor).not.toBeVisible()
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
  await expect(async () => {
    const bounds = await page.locator('.score-paper svg').first().boundingBox()
    expect(bounds?.width).toBeGreaterThan(290)
    expect(bounds?.width).toBeLessThan(390)
  }).toPass()
  await page.getByRole('tab', { name: '源码', exact: true }).click()
  await expect(editor).toHaveText('{title="手机试改"}{4/4}\nN: 1 2 3 4 |||', { useInnerText: true })
  await page.goto('/scores')
  await expect(page.getByRole('navigation', { name: '最近编辑' })).toHaveCount(0)
  const card = page.locator('.score-list .score-card').first()
  expect((await card.boundingBox())!.width).toBeGreaterThan(320)
  await page.getByRole('searchbox', { name: '搜索乐谱' }).fill('本地')
  await expect(page.locator('.score-list .score-card')).toHaveCount(0)
  await page.getByRole('searchbox', { name: '搜索乐谱' }).fill('内置 6/8')
  await expect(page.locator('.score-list .score-card').first()).toContainText('6/8')
  await expect(page.getByRole('button', { name: '紧凑列表' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('mobile PNG keeps text pixels and system fonts across continuous and paged reading modes', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.addInitScript(() => localStorage.setItem('m3n:render-mode', 'continuous'))
  await page.goto('/editor')
  await waitForEditor(page)
  // Keep enough forced rows to exercise multiple pages at the compact
  // production spacing with automatic reader width selection.
  const rows = 24, lastEvent = `m3n-e-${rows * 4}`
  await page.getByRole('textbox', { name: 'M3N source' }).fill(`{title="中文验证"}{4/4}\nN: ${Array.from({ length: rows }, () => '1 2 3 4 |').join(' {br} ')}||\nL: ${'春天来了'.repeat(rows)}`)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page).toHaveURL(/\/scores\/local-/)
  await expect(page.locator(`.score-paper [data-m3n-id="${lastEvent}"]`).first()).toBeAttached()
  const expectedText = await capturePngTextRegions(page, ['中文验证', '春', '1'])
  // Simulate an SVG image decoder that cannot paint any native text.
  // Exported pixels must already contain titles, lyrics and note numbers.
  await page.evaluate(() => {
    const serialize = XMLSerializer.prototype.serializeToString
    XMLSerializer.prototype.serializeToString = function (node) {
      const copy = node.cloneNode(true)
      if (copy instanceof SVGSVGElement) for (const text of copy.querySelectorAll('text')) text.remove()
      return serialize.call(this, copy)
    }
  })
  for (const paged of [false, true]) {
    await openScoreSettings(page)
    const pagination = page.getByRole('switch', { name: '分页', exact: true })
    if (await pagination.isChecked() !== paged) await pagination.click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.score-paper')).toHaveAttribute('data-render-mode', paged ? 'paged' : 'continuous')
    await waitForEditor(page)
    if (paged) expect(await page.locator('.score-page-sheet').count()).toBeGreaterThan(1)
    await openScoreSettings(page)
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/\.png$/)
    const path = info.outputPath(`system-fonts-${paged}.png`)
    await download.saveAs(path)
    const bytes = await readFile(path)
    expect(bytes.subarray(1, 4).toString()).toBe('PNG')
    expect(bytes.readUInt32BE(20)).toBeGreaterThan(bytes.readUInt32BE(16))
    if (!paged) await assertPngTextPixels(page, bytes, expectedText)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
  }
  expect(requests.filter(url => /NotoSansSC|fontkit|score-fonts\.bin/.test(url))).toEqual([])
})
