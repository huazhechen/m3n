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

  await expect(page).toHaveURL(/\/scores\/local-/)
  await waitForMount(page, '.score-reader svg')
  await expect(page.locator('.score-reader svg').first()).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('link', { name: '编辑' }).click()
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
  await expect(page).toHaveURL(editorUrl.replace('/editor/', '/scores/'))
  const entries = await page.evaluate(() => JSON.parse(localStorage.getItem('m3n:local-scores') ?? '[]'))
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ source: revised })
})

test('sharing retries API failure and displays the returned source', async ({ page }) => {
  let sharedId = '', attempts = 0, reads = 0
  await page.route('**/api/scores/**', async route => {
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON() as { id: string; source: string }
      expect(payload.source).toBe(source)
      if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Sharing unavailable' } })
      sharedId = payload.id
      return route.fulfill({ json: { id: sharedId } })
    }
    expect(route.request().url()).toContain(`/api/scores/${sharedId}`)
    reads++
    return route.fulfill({ json: { source, createdAt: '2026-11-30T00:00:00Z' } })
  })
  await page.goto('/editor', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.cm-content')
  await page.getByLabel('M3N source').fill(source)
  await page.getByRole('button', { name: '分享', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Sharing unavailable')
  await expect(page.getByLabel('M3N source')).toHaveText(source, { useInnerText: true })
  await page.getByRole('button', { name: '分享', exact: true }).click()
  await expect(page).toHaveURL(url => Boolean(sharedId) && url.pathname === `/scores/${sharedId}`)
  await expect(page.locator('.score-reader svg').first()).toBeVisible()
  expect(attempts).toBe(2)
  expect(reads).toBe(1)
})
