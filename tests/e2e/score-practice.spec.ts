import { test, expect, type Page } from './fixtures'

test.describe.configure({ mode: 'parallel' })

async function openPiece(page: Page, lastBar = '0 5 6 7') {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(lastBar => {
    const source = '{title="音阶练习"}{key=C}{4/4}\nN: ' + '1 2 3 4 | '.repeat(19) + lastBar + ' |||'
    localStorage.setItem('m3n:local-scores', JSON.stringify([{ id: 'local-practice', source, createdAt: '2026-01-01' }]))
    localStorage.setItem('m3n:sight-reading', JSON.stringify({ soundEnabled: false }))
  }, lastBar)
  await page.goto('/local-practice')
  await page.getByRole('button', { name: '演奏', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '音阶练习 · 演奏' })).toBeVisible()
  await expect(page.getByLabel('结束小节')).toHaveValue('20')
  await expect(page.getByRole('dialog').getByText('按键发声')).toHaveCount(0)
  await expect(page.getByRole('dialog').getByText('音域')).toHaveCount(0)
}

test('practice a selected bar repeatedly and return to the reader', async ({ page }) => {
  await openPiece(page)
  await page.getByLabel('起始小节').selectOption('20')
  await page.getByRole('switch', { name: '音级颜色' }).click()
  await page.getByRole('switch', { name: '循环演奏' }).click()
  await page.getByText('开始演奏').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '3')
  await expect(page.locator('.sight-reading-score g.measure')).toHaveCount(1)
  await expect(page.locator('.sight-reading-buttons button').first()).toBeEnabled()
  const firstHead = page.locator('.sight-reading-score .notehead text').first()
  await expect(firstHead).toHaveCSS('fill', 'rgb(224, 32, 32)')
  await page.keyboard.press('5')
  await expect(firstHead).toHaveCSS('fill', 'rgb(224, 32, 32)')
  await expect(page.locator('.sight-reading-names button span').nth(4)).toHaveCSS('color', 'rgb(224, 32, 32)')
  await expect(page.locator('[data-note-feedback="correct"] .sight-reading-answer-mark')).toHaveCSS('stroke', 'rgb(25, 113, 59)')
  await page.keyboard.press('1')
  await expect(page.locator('[data-note-feedback="incorrect"] .sight-reading-answer-mark')).toHaveCSS('stroke', 'rgb(175, 37, 42)')
  await expect(page.locator('.sight-reading-current .notehead text')).toHaveCSS('fill', 'rgb(0, 157, 173)')
  await page.keyboard.type('67')
  await expect(page.getByText('循环演奏 · 第 2 轮')).toBeVisible()
  await page.getByLabel('结束练习').click()
  await page.getByLabel('返回乐谱').click()
  await expect(page.getByLabel('演奏', { exact: true })).toBeVisible()
})

test('a long passage follows the active staff and reaches the last bar', async ({ page }) => {
  await openPiece(page)
  await page.getByText('开始演奏').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '79')
  await expect(page.locator('.sight-reading-names button').first()).toBeEnabled()
  await expect(page.locator('.sight-reading-names button')).toHaveCount(7)
  await page.keyboard.type('1234'.repeat(19))
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '76')
  await expect(page.locator('.sight-reading-current')).toBeInViewport()
  await expect(page.locator('.sight-reading-buttons button').first()).toBeEnabled()
  await page.keyboard.type('567')
  await expect(page.getByText('再练一次')).toBeVisible()
})

for (const piece of [true, false]) test(`tap rhythm from ${piece ? 'a score' : 'random practice'}`, async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => { Object.assign(window, { AudioContext: undefined, webkitAudioContext: undefined }) })
  if (piece) {
    await openPiece(page)
    await page.getByLabel('结束小节').selectOption('1')
  } else await page.goto('/tools/sight-reading')
  if (!piece) await page.getByLabel('节奏').selectOption('0')
  await page.getByRole('button', { name: '节奏', exact: true }).click()
  if (!piece) {
    const difficulty = page.getByLabel('难度')
    await expect(difficulty.locator('option')).toHaveText(['基础', '进阶', '高级'])
    await expect(difficulty).toHaveValue('1')
  }
  await expect(page.getByText('口琴布局')).toHaveCount(0)
  await page.getByText(piece ? '开始演奏' : '开始练习').click()
  const start = page.getByRole('button', { name: '开始跟拍 · 空格键' })
  await expect(start).toBeEnabled()
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 500)
  await page.clock.runFor(4000)
  await expect(page.locator('.startup-beat-highlight')).toHaveCount(0)
  if (piece) await start.click()
  else await page.keyboard.press('Space')
  await expect(page.getByText(/预备拍 [123]/)).toBeVisible()
  await page.clock.runFor(3000)
  await expect(page.locator('.practice-pad')).toBeEnabled()
  await page.clock.runFor(200)
  const current = page.locator('.sight-reading-current').first()
  await expect(current).toHaveAttribute('data-note-feedback', 'incorrect')
  await expect(current.locator('.notehead text')).toHaveCSS('fill', 'rgb(175, 37, 42)')
  await page.keyboard.press('Space')
  await expect(page.getByRole('status')).toContainText('过晚')
  const lights = page.locator('.sight-reading-score [data-timing]')
  await expect(lights.first()).toHaveAttribute('data-timing', '过晚')
  await expect(lights.first()).toBeInViewport()
  if (piece) {
    await page.clock.runFor(800)
    await page.keyboard.press('Space')
    await expect(lights.nth(1)).toHaveAttribute('data-timing', '精准')
    await page.clock.runFor(890)
    await page.keyboard.press('Space')
    await expect(lights.nth(2)).toHaveAttribute('data-timing', '稍早')
    await page.clock.runFor(2370)
  } else await page.clock.runFor(4100)
  if (piece) await expect(page.getByText('再练一次')).toBeVisible()
  else {
    await expect(page.getByText(/失误 [1-9]/)).toBeVisible()
    await page.getByLabel('结束练习').click()
    await page.getByText('练习记录').click()
    const totals = page.locator('.practice-history-totals dd')
    await expect(totals.first()).toHaveText(/[1-9]\d* 拍/)
    await expect(totals.nth(1)).toHaveText(/^[0-9]{1,2}%$/)
    await expect(page.getByRole('img', { name: /准确率与平均偏差/ })).toBeVisible()
    await page.getByLabel('返回练习').click()
    await page.getByLabel('加快速度').click()
    await page.getByText('练习记录').click()
    await expect(totals.first()).toHaveText('0 拍')
    await page.getByRole('tab', { name: '全局' }).click()
    await expect(totals.first()).toHaveText(/[1-9]\d* 拍/)
  }
})

test('rhythm pad and space trigger one wooden tap each when sound is enabled', async ({ page }) => {
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when) {
      if (this.type === 'triangle') document.body.dataset.knocks = String(Number(document.body.dataset.knocks ?? 0) + 1)
      start.call(this, when)
    }
  })
  await page.goto('/tools/sight-reading')
  await page.getByRole('button', { name: '节奏', exact: true }).click()
  for (const enabled of [true, false]) {
    if (!enabled) await page.getByRole('switch', { name: '按键发声' }).click()
    await page.getByText('开始练习').click()
    const pad = page.locator('.practice-pad')
    await pad.click()
    await expect(pad).toBeEnabled()
    await pad.click()
    await page.keyboard.press('Space')
    await expect(page.locator('body')).toHaveAttribute('data-knocks', '2')
    await page.getByLabel('结束练习').click()
  }
})

test('advanced compound meter renders rests in a scrolling rhythm score', async ({ page }) => {
  await page.goto('/tools/sight-reading')
  await page.getByRole('button', { name: '节奏', exact: true }).click()
  await page.getByLabel('拍号').selectOption('6/8')
  await page.getByLabel('难度').selectOption('3')
  await page.getByLabel('无限模式').click()
  await page.getByText('开始练习').click()
  await expect(page.locator('.practice-pad')).toBeEnabled()
  await expect(page.locator('.sight-reading-score g.rest .rest-symbol').first()).toBeVisible()
  await expect(page.locator('.sight-reading-score svg')).toHaveCount(5)
})

test('a leading rest in a score accepts silence and flags repeated taps only once', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => { Object.assign(window, { AudioContext: undefined, webkitAudioContext: undefined }) })
  await openPiece(page)
  await page.getByLabel('起始小节').selectOption('20')
  await page.getByRole('button', { name: '节奏', exact: true }).click()
  await page.getByText('开始演奏').click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '4')
  const start = page.locator('.practice-pad')
  await expect(start).toBeEnabled()
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 500)
  await start.click()
  await page.clock.runFor(3200)
  await expect(page.getByRole('status')).toContainText('休止')
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await expect(page.getByText('失误 1')).toBeVisible()
  await expect(page.locator('[data-timing="误拍"]')).toBeInViewport()
  await page.clock.runFor(690)
  await page.keyboard.press('Space')
  await expect(page.locator('[data-timing="稍早"]')).toBeVisible()
})

test('score accidentals fill fixed honeycomb positions with both names', async ({ page }) => {
  await openPiece(page, '1# 2# 4# 5#/ 6#/')
  await page.getByLabel('起始小节').selectOption('20')
  await page.getByText('开始演奏').click()
  const keys = page.locator('.sight-reading-names button')
  await expect(keys.first()).toBeEnabled()
  await expect(keys).toHaveText(['1', '2', '3', '4', '5', '6', '7', '1♯2♭', '2♯3♭', '4♯5♭', '5♯6♭', '6♯7♭'])
  const boxes = await keys.evaluateAll(buttons => buttons.map(button => {
    const { x, y, width, height } = button.getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2, width }
  }))
  for (const [i, degree] of [1, 2, 4, 5, 6].entries()) {
    const natural = boxes[degree - 1]!
    const sharp = boxes[7 + i]!
    expect(sharp.width).toBeLessThan(natural.width)
    expect(sharp.x).toBeCloseTo((natural.x + boxes[degree]!.x) / 2, 0)
    if (degree < 3) expect(sharp.y).toBeGreaterThan(natural.y)
    else expect(sharp.y).toBeLessThan(natural.y)
  }
  const bounds = await page.locator('.sight-reading-names').boundingBox()
  await keys.nth(7).click()
  expect(await page.locator('.sight-reading-names').boundingBox()).toEqual(bounds)
  await expect(keys.nth(7)).toHaveAttribute('data-feedback', 'correct')
  await page.keyboard.press('Shift+Digit2')
  await keys.nth(9).click()
  await keys.nth(10).click()
  await keys.nth(11).click()
  await expect(page.getByText('再练一次')).toBeVisible()
})

test('performance keeps the reader mounted and closes from a round with Escape', async ({ page }) => {
  await openPiece(page)
  const dialog = page.getByRole('dialog', { name: '音阶练习 · 演奏' })
  const paper = await page.locator('.score-paper').elementHandle()
  const bounds = await dialog.boundingBox()
  await page.getByText('开始演奏').click()
  await expect(page.getByLabel('结束练习')).toBeVisible()
  expect(await dialog.boundingBox()).toEqual(bounds)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await paper!.evaluate(node => node.isConnected)).toBe(true)
  await expect(page.getByRole('button', { name: '演奏', exact: true })).toBeEnabled()
})

test('enharmonic spellings share one key including the natural third', async ({ page }) => {
  await openPiece(page, '2# 4b 3= 3b')
  await page.getByLabel('起始小节').selectOption('20')
  await page.getByText('开始演奏').click()
  const keys = page.locator('.sight-reading-names button')
  await expect(keys).toHaveText(['1', '2', '34♭', '4', '5', '6', '7', '2♯3♭'])
  const sharp = page.getByRole('button', { name: '2♯ / 3♭' })
  const third = page.getByRole('button', { name: '3 / 4♭' })
  await sharp.click()
  await third.click()
  await expect(third).toHaveAttribute('data-feedback', 'correct')
  await third.click()
  await sharp.click()
  await expect(page.getByText('再练一次')).toBeVisible()
})

for (const mode of ['reading', 'ear']) test(`${mode} uses the same two-row half-offset keyboard`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => {
    localStorage.setItem('m3n:sight-reading', JSON.stringify({ soundEnabled: false, }))
  })
  await page.goto('/tools/sight-reading' + (mode === 'ear' ? '?mode=ear' : ''))
  await page.getByText('开始练习', { exact: true }).click()
  const keyboard = page.locator('.sight-reading-names')
  await expect(keyboard.locator('button')).toHaveText(['1', '2', '3', '4', '5', '6', '7'])
  for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(viewport)
    const boxes = await keyboard.locator('button').evaluateAll(buttons => buttons.map(button => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    }))
    const step = boxes[1]!.x - boxes[0]!.x
    for (let i = 0; i < 7; i++) {
      expect(boxes[i]!.y).toBeCloseTo(boxes[i < 3 ? 0 : 3]!.y, 1)
    }
    expect(boxes[3]!.x - boxes[2]!.x).toBeCloseTo(step / 2, 1)
    expect(boxes[3]!.y).toBeGreaterThan(boxes[2]!.y)
    await expect(keyboard).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
