import { capturePngTextRegions, assertPngTextPixels } from './png-text'
import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures'
import { openScoreSettings } from './score-settings'
import { waitForEditor } from './editor-state'

// Keep the native raster export late in the serial browser queue, so its
// canvas allocations do not overlap initial module transforms and font proofs.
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
  const rows = 16, lastEvent = `m3n-e-${rows * 4}`
  await page.getByRole('textbox', { name: 'M3N source' }).fill(`{title="中文验证"}{4/4}\nN: ${Array.from({ length: rows }, () => '1 2 3 4 |').join(' {br} ')}||\nL: ${'春天来了'.repeat(rows)}`)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page).toHaveURL(/\/scores\/local-/)
  await expect(page.locator(`.score-paper [data-m3n-id="${lastEvent}"]`).first()).toBeAttached()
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
    await page.evaluate(() => document.fonts.ready)
    const expectedText = !paged ? await capturePngTextRegions(page, ['中文验证', '春', '1']) : null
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
    if (expectedText) await assertPngTextPixels(page, bytes, expectedText)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
  }
  expect(requests.filter(url => /NotoSansSC|fontkit|score-fonts\.bin/.test(url))).toEqual([])
})
