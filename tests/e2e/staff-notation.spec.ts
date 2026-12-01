import { waitForEditor } from './editor-state'
import { expect, test } from './fixtures'
import { openScoreSettings, selectNotationMode } from './score-settings'
import { analyzeM3N, scoreEventIds } from '@m3n/notation'


test('staff editor preserves width, locates source, highlights playback and keeps playback alive across modes and transposition', async ({ page }) => {
  const wasm: string[] = []
  page.on('request', request => { if (request.url().includes('.wasm')) wasm.push(request.url()) })
  await page.goto('/editor')
  await waitForEditor(page)
  const source = '{title="五线谱验证"}{key=D}{4/4}{360qpm}\nN: [123:2] 4 5 | [135:h] 6 7 1e | 1e 7 6 5 |||\nL: 春夏秋冬天 | 山川天地 | 明月清风\nB: 1d 2d 3d 4d | 5d 6d 7d 1 | 1 7d 6d 5d |'
  const { score } = analyzeM3N(source)
  const tupletId = scoreEventIds(score).get(score.parts.get('score')!.melody[0]!.events[0]!)!
  await page.getByLabel('M3N source').fill(source)
  const paper = page.locator('.score-paper')
  await expect(paper.locator('svg[data-engine="m3n"]').first()).toBeVisible()
  expect(wasm).toHaveLength(0)
  await openScoreSettings(page)
  await expect(page.getByRole('slider', { name: '乐谱宽度' })).toHaveValue('30')
  await expect(paper.locator('svg[data-engine="m3n"]').first()).toHaveAttribute('width', '720')
  await selectNotationMode(page, '五线谱')
  await expect(paper).toHaveAttribute('data-notation', 'staff')
  await expect(paper.locator('g.staff').first()).toBeVisible()
  await expect(paper.locator('svg svg, use, polygon, polyline, ellipse')).toHaveCount(0)
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  await expect(paper.locator(':scope > .score-page-sheet > svg, :scope > svg').first()).toHaveAttribute('width', '720')
  expect(wasm).toHaveLength(0)
  await page.keyboard.press('Escape')
  const tupletNotehead = paper.locator(`[id="${tupletId}-n1"] .notehead`)
  await tupletNotehead.click()
  // Seeking may collapse the selected source range during player setup.
  // Both states must retain the exact token endpoint and score association.
  const editor = page.getByLabel('M3N source')
  await expect.poll(() => editor.evaluate(element => Reflect.get(element, 'cmTile').root.view.state.selection.main.head as number))
    .toBe(source.indexOf('[123:2]') + '[123:2]'.length)
  await expect(editor).toBeFocused()
  await expect(paper.locator(`[id="${tupletId}"].is-cursor-active, [id="${tupletId}"] .is-cursor-active`)).toHaveCount(1)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(paper.locator('g.note.is-playing, g.tuplet.is-playing, g.chord.is-playing').first()).toBeVisible({ timeout: 15_000 })
  const originalNote = await tupletNotehead.innerHTML()
  await openScoreSettings(page)
  await page.getByRole('button', { name: /^移调，当前/ }).click()
  await page.getByRole('dialog', { name: '选择调性' }).getByRole('button', { name: 'E大调', exact: true }).click()
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  expect(await tupletNotehead.innerHTML()).not.toEqual(originalNote)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await selectNotationMode(page, '简谱')
  await expect(paper).toHaveAttribute('data-notation', 'numbered')
  await openScoreSettings(page)
  await expect(page.getByRole('slider', { name: '乐谱宽度' })).toHaveValue('30')
  await expect(paper.locator('svg[data-engine="m3n"]').first()).toHaveAttribute('width', '720')
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await selectNotationMode(page, '五线谱')
  await expect(paper.locator('g.staff').first()).toBeVisible()
  expect(wasm).toHaveLength(0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(paper).toHaveAttribute('data-notation', 'staff')
  await expect(paper.locator('g.staff').first()).toBeVisible()
})

test('a failed staff module permits numbered notation and recovers after reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('m3n:notation-mode', 'staff'))
  const staffModules = /\/(?:staff-score|staff-engine)[^/]*\.js$/
  await page.route(staffModules, route => route.abort())
  await page.goto('/scores/huan_le_song_01')
  await expect(page.locator('.render-message')).toBeVisible()
  await selectNotationMode(page, '简谱')
  await expect(page.locator('.score-paper svg[data-engine="m3n"]').first()).toBeVisible()
  await expect(page.locator('.render-message')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '准备五线谱', exact: true })).toHaveCount(0)
  // Failed ESM imports remain in the browser module map. A reload starts a
  // fresh module graph; switching notation alone cannot retry that URL.
  await page.unroute(staffModules)
  await page.reload()
  await selectNotationMode(page, '五线谱')
  await expect(page.locator('.score-paper g.staff').first()).toBeVisible()
  await expect(page.locator('.render-message')).toHaveCount(0)
})


test('preloads staff in the editor without delaying numbered rendering or repeating the download', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const staffModules = /\/(?:staff-score|staff-engine)[^/]*\.js$/
  const requests: string[] = []
  page.on('request', request => { if (staffModules.test(request.url())) requests.push(request.url()) })
  await page.route(staffModules, async route => { await held; await route.continue() })
  try {
    await page.goto('/editor')
    await waitForEditor(page)
    await page.getByLabel('M3N source').fill('{title="预加载验证"}{4/4}\nN: 1 2 3 4 |||')
    await expect(page.locator('.score-paper g.note')).toHaveCount(4)
    await expect.poll(() => requests.length).toBe(1)
    await expect(page.getByRole('dialog', { name: '准备五线谱', exact: true })).toHaveCount(0)
    const response = page.waitForResponse(staffModules)
    release()
    await (await response).finished()
    await selectNotationMode(page, '五线谱')
    await expect(page.locator('.score-paper g.staff').first()).toBeVisible()
    expect(requests).toHaveLength(1)
    await expect(page.getByRole('dialog', { name: '准备五线谱', exact: true })).toHaveCount(0)
  } finally { release() }
})
