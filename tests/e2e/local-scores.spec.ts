import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'
import { waitForEditor } from './editor-state'

const source = '{title="Local test"}\n{key=C} {4/4} {120qpm}\nN: 1 2 3 4 |||'

test('recovers the latest draft, retries a quota failure and reuses the saved id', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'm3n:local-scores' && Reflect.get(window, 'rejectLocalWrite')) throw new DOMException('Full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.goto('/editor', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.cm-content')
  await page.getByLabel('M3N source').fill(source)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('m3n:draft:new') ?? 'null')?.source), { intervals: [40, 80, 100] }).toBe(source)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.cm-content')
  await expect(page.getByLabel('M3N source')).toHaveText(source, { useInnerText: true })
  await expect(page.getByRole('status', { name: '草稿保存状态' })).toHaveCount(0)
  await page.evaluate(() => Reflect.set(window, 'rejectLocalWrite', true))
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('alert')).toContainText('本地保存失败')
  await expect(page).toHaveURL(/\/editor$/)
  await expect(page.getByLabel('M3N source')).toHaveText(source, { useInnerText: true })
  await page.evaluate(() => Reflect.set(window, 'rejectLocalWrite', false))
  await page.getByRole('button', { name: '保存' }).click()

  await expect(page).toHaveURL(/\/local-/)
  await waitForMount(page, '.score-reader svg')
  await expect(page.locator('.score-reader svg').first()).toBeVisible({ timeout: 30_000 })

  await expect(page.locator('.top-nav').getByRole('button', { name: '更多', exact: true })).toHaveCount(0)
  await expect(page.locator('.top-nav').getByRole('button', { name: '导出 PNG', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '谱间', exact: true }).click()
  const localCard = page.getByRole('region', { name: '本地作品' }).locator('.is-local-card').filter({ hasText: 'Local test' })
  await localCard.getByRole('button', { name: '操作《Local test》', exact: true }).click()
  const actions = page.getByRole('dialog', { name: '操作《Local test》', exact: true })
  await expect(actions.getByRole('button', { name: '删除《Local test》', exact: true })).toBeVisible()
  await expect(page.locator('.score-card:not(.is-local-card)').getByRole('link', { name: /^编辑/ })).toHaveCount(0)
  await actions.getByRole('link', { name: '编辑《Local test》', exact: true }).click()
  await expect(page).toHaveURL(/\/editor\/local-/)
  await expect(page.getByLabel('M3N source')).toHaveText(source, { useInnerText: true })
  const editorUrl = page.url()
  const revised = source.replace('Local test', 'Local test revised')
  await waitForEditor(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const editor = page.getByRole('textbox', { name: 'M3N source', exact: true })
  await editor.fill(revised)
  await page.getByRole('tab', { name: '预览', exact: true }).click()
  await waitForMount(page, '.score-paper:not([aria-busy="true"]) svg')
  await expect(page.locator('.score-paper')).toContainText('Local test revised')
  await expect(editor).not.toBeVisible()
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
  await expect(async () => {
    const bounds = await page.locator('.score-paper svg').first().boundingBox()
    expect(bounds?.width).toBeGreaterThan(290)
    expect(bounds?.width).toBeLessThan(390)
  }).toPass()
  await page.getByRole('tab', { name: '源码', exact: true }).click()
  await expect(editor).toHaveText(revised, { useInnerText: true })
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page).toHaveURL(editorUrl.replace('/editor/', '/'))
  const entries = await page.evaluate(() => JSON.parse(localStorage.getItem('m3n:local-scores') ?? '[]'))
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ source: revised })
})

test('local actions keep mobile cards compact and support native and fallback dismissal and deletion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.addInitScript(source => {
    localStorage.setItem('m3n:local-scores', JSON.stringify([{
      id: 'local-actions', source, createdAt: '2026-01-01',
    }]))
  }, source)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const card = page.locator('.is-local-card')
  const trigger = page.getByRole('button', { name: '操作《Local test》', exact: true })
  const actions = page.getByRole('dialog', { name: '操作《Local test》', exact: true })
  for (const fallback of [false, true]) {
    if (fallback) {
      await page.addInitScript(() => {
        delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover
        delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover
      })
      await page.reload({ waitUntil: 'domcontentloaded' })
    }
    await expect(trigger).toBeVisible()
    const before = (await card.boundingBox())!
    expect(before.height).toBeLessThan(110)
    const target = (await trigger.boundingBox())!
    expect(target.width).toBeGreaterThanOrEqual(44)
    expect(target.height).toBeGreaterThanOrEqual(44)
    await trigger.click()
    await expect(actions).toBeVisible()
    if (fallback) await expect(actions).toHaveAttribute('data-popover-fallback', '')
    const bounds = (await actions.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(8)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(312)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(836)
    expect((await card.boundingBox())!.height).toBe(before.height)
    await expect(actions.getByRole('link', { name: '编辑《Local test》', exact: true })).toHaveAttribute('href', '/editor/local-actions')
    await page.keyboard.press('Escape')
    await expect(actions).toBeHidden()
    await expect(trigger).toBeFocused()
    await trigger.click()
    await page.getByRole('searchbox', { name: '搜索乐谱', exact: true }).click()
    await expect(actions).toBeHidden()
    await trigger.click()
    page.once('dialog', dialog => dialog.dismiss())
    await actions.getByRole('button', { name: '删除《Local test》', exact: true }).click()
    await expect(actions).toBeHidden()
    await expect(card).toBeVisible()
    await expect(page).toHaveURL('/')
  }
  await trigger.click()
  page.once('dialog', dialog => dialog.accept())
  await actions.getByRole('button', { name: '删除《Local test》', exact: true }).click()
  await expect(card).toHaveCount(0)
})

test('reports failed draft autosaves and clears the error after a successful retry', async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('m3n:draft:') && Reflect.get(window, 'rejectDraftWrite')) throw new DOMException('Full', 'QuotaExceededError')
      return write.call(this, key, value)
    }
  })
  await page.goto('/editor', { waitUntil: 'domcontentloaded' })
  await waitForEditor(page)
  const initial = await page.getByLabel('M3N source').innerText()
  await page.evaluate(() => Reflect.set(window, 'rejectDraftWrite', true))
  await page.getByLabel('M3N source').fill('{4/4}\nN: 1 2 3 4 |||')
  await expect(page.getByRole('alert')).toContainText('草稿未能保存')
  await page.getByLabel('M3N source').fill(initial)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.evaluate(() => Reflect.set(window, 'rejectDraftWrite', false))
  await page.getByLabel('M3N source').fill('{4/4}\nN: 4 3 2 1 |||')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('m3n:draft:new') ?? 'null')?.source)).toBe('{4/4}\nN: 4 3 2 1 |||')
  await page.getByLabel('M3N source').fill(initial)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('m3n:draft:new') ?? 'null')?.source)).toBe(initial)
})
