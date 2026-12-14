import { expect, test } from './fixtures'
import { DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound } from '../../src/lib/sight-reading'

for (const continuous of [false, true]) test(`persists completed rows and partial exits with ${continuous ? 'infinite' : 'ordinary'} practice`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(continuous => {
    Math.random = () => .5
    if (!localStorage.getItem('m3n:sight-reading')) localStorage.setItem('m3n:sight-reading', JSON.stringify({
      settings: { key: 'C', lastHole: 4, rhythms: [], tempo: 'free' }, labelMode: 'degree', soundEnabled: false, continuous,
    }))
  }, continuous)
  await page.goto('/tools/sight-reading')
  await page.getByRole('button', { name: '开始练习', exact: true }).click()
  const names = page.getByRole('group', { name: '顺序按键' })
  const music = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: [] }, () => .5)
  await expect(names.getByRole('button').first()).toBeEnabled()
  // Each synthetic row has eight quarter-note attacks. Stop during scrolling.
  for (let index = 0; index < 8; index++) await page.keyboard.press(String(music.answers[index]!.degree))
  await expect(page.getByText('本次 8 音 · 已完成 1 行')).toBeVisible()
  // Wrong attempt in the next row must survive exit as an interrupted note.
  const wrong = music.answers[8]!.degree === 1 ? 2 : 1
  await page.keyboard.press(String(wrong))
  await page.getByRole('button', { name: '结束练习' }).click()
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '练习记录', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '返回练习' })).toHaveClass('action-button')
  await expect(page.getByText('准确率按首次答对计算。', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: '当前配置' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '当前配置' }).press('Home')
  await expect(page.getByRole('tab', { name: '全局', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '全局', exact: true }).press('End')
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('9 音')
  const current = page.getByRole('tabpanel', { name: '当前配置', exact: true })
  await expect(current.locator('dd').nth(0)).toHaveText('9 音')
  await expect(current.locator('dd').nth(1)).toHaveText('89%')
  await expect(current.locator('dd').nth(2)).toContainText('音/分钟')
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('slider')).toHaveCount(0)
  await expect(page.getByRole('img', { name: /准确率与速度曲线/ })).toHaveCount(1)
  await expect(current.getByRole('status')).toContainText('第 2–2 行')
  await current.getByRole('img').press('Home')
  await expect(current.getByRole('status')).toContainText('第 1–1 行')
  await expect(page.getByRole('region', { name: '数据管理' }).getByRole('button')).toHaveText(['清空记录'])
  const clearButton = page.getByRole('button', { name: '清空记录', exact: true })
  await expect(clearButton).toHaveCSS('color', 'rgb(180, 35, 24)')
  const placement = await clearButton.evaluate(button => {
    const box = button.getBoundingClientRect()
    const parent = button.closest('section')!.getBoundingClientRect()
    return { offset: Math.abs((box.left + box.right - parent.left - parent.right) / 2), bottom: parent.bottom - box.bottom }
  })
  expect(placement.offset).toBeLessThan(1)
  expect(placement.bottom).toBeGreaterThanOrEqual(24)
  for (const viewport of [{ width: 390, height: 640 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    const overflow = await page.evaluate(() => {
      const selectors = ['html', 'body', '.sight-reading-history-container', '.practice-history']
      return selectors.map(selector => {
        const element = document.querySelector(selector)!
        return { selector, x: element.scrollWidth - element.clientWidth, y: element.scrollHeight - element.clientHeight }
      })
    })
    for (const item of overflow) { expect(item.x, item.selector).toBeLessThanOrEqual(1); expect(item.y, item.selector).toBeLessThanOrEqual(1) }
    await expect(page.getByRole('button', { name: '清空记录', exact: true })).toBeInViewport()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page).toHaveURL(/\/tools\/sight-reading\/history$/)
  await page.reload()
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('9 音')
  await page.getByRole('button', { name: '返回练习', exact: true }).click()
  await page.getByRole('combobox', { name: '音域', exact: true }).selectOption('5')
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(current.locator('dd')).toHaveText(['0 音', '—', '— 音/分钟'])
  await expect(current.getByText('此配置下尚无练习记录。')).toBeVisible()
  await page.getByRole('tab', { name: '全局', exact: true }).click()
  const all = page.getByRole('tabpanel', { name: '全局', exact: true })
  await expect(all.locator('dd').first()).toHaveText('9 音')
  await expect(all.locator('dd').nth(1)).toHaveText('89%')
  await expect(page.getByRole('img')).toHaveCount(1)
  await page.getByRole('tab', { name: '当前配置', exact: true }).click()
  await expect(current.locator('dd').first()).toHaveText('0 音')
  await page.reload()
  await expect(current.locator('dd').first()).toHaveText('0 音')
  await page.getByRole('button', { name: '返回练习', exact: true }).click()
  await page.getByRole('combobox', { name: '音域', exact: true }).selectOption('4')
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(current.locator('dd').nth(0)).toHaveText('9 音')
  await expect(current.locator('dd').nth(1)).toHaveText('89%')
  await expect(current.locator('dd').nth(2)).toContainText('音/分钟')
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('m3n:sight-reading')!)
    Object.assign(p, { soundEnabled: true, continuous: !p.continuous, labelMode: 'pitch' })
    p.settings.tempo = 60
    localStorage.setItem('m3n:sight-reading', JSON.stringify(p))
  })
  await page.reload()
  await expect(current.locator('dd').first()).toHaveText('9 音')
  await page.getByRole('button', { name: '清空记录', exact: true }).click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '清空记录', exact: true }).click()
  await page.getByRole('button', { name: '确认清空', exact: true }).click()
  await expect(current.locator('dd')).toHaveText(['0 音', '—', '— 音/分钟'])
  await expect(page.getByRole('img')).toHaveCount(0)
  await page.reload()
  await expect(current.locator('dd')).toHaveText(['0 音', '—', '— 音/分钟'])
})

test('shows missed timed notes in the core accuracy statistic', async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
    Math.random = () => .5
    localStorage.setItem('m3n:sight-reading', JSON.stringify({ settings: { key: 'C', lastHole: 4, rhythms: [], tempo: 120 }, labelMode: 'degree', soundEnabled: false, continuous: true }))
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await page.getByRole('button', { name: '开始练习', exact: true }).click()
  await expect(page.getByRole('button', { name: '开始跟拍' })).toBeEnabled()
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 500)
  await page.getByRole('button', { name: '开始跟拍' }).click({ force: true })
  await page.clock.runFor(1500)
  await expect(page.locator('.sight-reading-progress [role="status"]')).toHaveText('第 1 音')
  await page.clock.runFor(4100)
  await page.getByRole('button', { name: '结束练习' }).click()
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('8 音')
  await expect(page.getByRole('tabpanel', { name: '当前配置', exact: true }).locator('dd')).toHaveText(['8 音', '0%', '120 音/分钟'])
  await expect(page.getByRole('button', { name: /导入|导出/ })).toHaveCount(0)
})

test('merges concurrent tabs and keeps a failed save available for retry', async ({ page, context }) => {
  await context.addInitScript(() => {
    Math.random = () => .5
    localStorage.setItem('m3n:sight-reading', JSON.stringify({ settings: { key: 'C', lastHole: 4, rhythms: [], tempo: 'free' }, labelMode: 'degree', soundEnabled: false }))
  })
  const other = await context.newPage()
  for (const target of [page, other]) {
    await target.goto('/tools/sight-reading')
    await target.getByRole('button', { name: '开始练习', exact: true }).click()
    await expect(target.getByRole('group', { name: '顺序按键' }).getByRole('button').first()).toBeEnabled()
  }
  const music = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: [] }, () => .5)
  // Keep both tabs on their original sessions while their independent rows save.
  await Promise.all([page, other].map(async target => {
    for (const note of music.answers.slice(0, 8)) await target.getByRole('group', { name: '顺序按键' }).getByRole('button').nth(note.degree - 1).click()
    await target.getByRole('button', { name: '结束练习' }).click()
  }))
  await other.close()
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('16 音')
  await page.getByRole('button', { name: '返回练习' }).click()
  await page.evaluate(() => {
    const nativeTransaction = IDBDatabase.prototype.transaction
    Object.assign(window, { restoreHistoryStorage: () => { IDBDatabase.prototype.transaction = nativeTransaction } })
    IDBDatabase.prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      if (this.name === 'm3n:sight-reading-history') throw new DOMException('Storage unavailable', 'QuotaExceededError')
      return nativeTransaction.apply(this, args)
    }
  })
  await page.getByRole('button', { name: '开始练习', exact: true }).click()
  for (const note of music.answers.slice(0, 8)) await page.getByRole('group', { name: '顺序按键' }).getByRole('button').nth(note.degree - 1).click()
  await expect(page.getByText(/练习记录暂存于本次页面/)).toBeVisible()
  await page.getByRole('button', { name: '结束练习' }).click()
  await page.getByRole('button', { name: '练习记录', exact: true }).click()
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('24 音')
  await page.evaluate(() => (window as unknown as { restoreHistoryStorage: () => void }).restoreHistoryStorage())
  await page.getByRole('button', { name: '重试保存' }).click()
  await expect(page.getByRole('button', { name: '重试保存' })).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.practice-history-totals dd').first()).toHaveText('24 音')
})

test('ear history keeps the trend readable and all degree rows above data management', async ({ page }) => {
  await page.goto('/tools/sight-reading/history?mode=ear')
  await expect(page.locator('.practice-history-totals')).toBeVisible()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('m3n:sight-reading-history')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const rows = Array.from({ length: 180 }, (_, i) => {
      const target = i % 12
      const answer = i % 5 < 2 ? (target + Math.floor(i / 12)) % 12 : target
      return {
        preferences: { mode: 'ear', ear: { difficulty: '困难', length: 1 }, settings: { tempo: 'free', key: 'C' } },
        notes: [{ input: 'button', first: target === answer, correct: target === answer, attempts: 1,
          durationMs: 500 + i % 7 * 400, earPairs: { [target + '-' + answer]: 1 } }],
      }
    })
    const tx = db.transaction('history', 'readwrite')
    tx.objectStore('history').put({ version: 1, rows, archive: {}, points: [], archivedNotes: 0, watermarks: {}, archivedBefore: 0, days: {} }, 'ear')
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await page.getByRole('tab', { name: '全局' }).click()
  const chart = page.getByRole('img', { name: /准确率与平均答题时间/ })
  await expect(page.locator('.ear-breakdown tbody tr')).toHaveCount(12)
  await expect(page.locator('.ear-interval')).toContainText('–180 题')
  await chart.press('Home')
  await expect(page.locator('.ear-interval')).toContainText('第 1–')
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(viewport)
    const bounds = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      return { width: document.documentElement.scrollWidth, chartHeight: rect('.practice-history-chart').height,
        gap: rect('.practice-history-management').top - rect('.ear-breakdown').bottom }
    })
    expect(bounds.width).toBeLessThanOrEqual(viewport.width)
    expect(bounds.chartHeight).toBeGreaterThanOrEqual(170)
    expect(bounds.gap).toBeGreaterThan(0)
  }
  await page.getByRole('button', { name: '清空记录' }).click()
  await expect(page.getByText('确认清空本机全部练耳记录？此操作无法撤销。')).toBeInViewport()
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.ear-breakdown tbody tr')).toHaveCount(12)
})
