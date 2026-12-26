import { capturePngTextRegions, assertPngTextPixels } from './png-text'
import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures'
import { openScoreSettings } from './score-settings'
import { waitForEditor } from './editor-state'

// Keep the native raster export late in the serial browser queue, so its
// canvas allocations do not overlap initial module transforms and font proofs.
test('mobile PNG keeps colored notes, text pixels and shared fonts in a continuous score', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  const rows = 4
  const source = `{title="中文验证"}{4/4}\nN: ${Array.from({ length: rows }, () => '1 2 3 4 |').join(' {br} ')}||\nL: ${'春天来了'.repeat(rows)}`
  await page.addInitScript(source => localStorage.setItem('m3n:local-scores', JSON.stringify([
    { id: 'local-png', source, createdAt: '2026-01-01' },
  ])), source)
  await page.goto('/local-png', { waitUntil: 'domcontentloaded' })
  await waitForEditor(page)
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
  await page.evaluate(() => document.fonts.ready)
  await openScoreSettings(page)
  await page.getByRole('switch', { name: '音级颜色' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.score-paper')).toHaveAttribute('data-degree-colors', 'true')
  const expectedText = await capturePngTextRegions(page, ['中文验证', '春', '2'])
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.png$/)
  const path = info.outputPath('system-fonts.png')
  await download.saveAs(path)
  const bytes = await readFile(path)
  expect(bytes.subarray(1, 4).toString()).toBe('PNG')
  await assertPngTextPixels(page, bytes, expectedText)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(requests.filter(url => /\.(woff2?|ttf|otf)(?:[?#]|$)/.test(url))).toEqual([expect.stringMatching(/NotoSansSC-Regular-.*\.woff2$/)])
})
