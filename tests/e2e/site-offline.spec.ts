import { expect, test } from './fixtures'
import { waitForEditor } from './editor-state'
import { waitForMount } from './page-ready'

// Run the whole-site SW exercise late in the single browser queue, after
// startup transforms, to avoid overlapping its cache installation with them.
test.use({ serviceWorkers: 'allow' })

test('silently prepares unvisited pages and resources for offline reading, editing, playback and export', async ({ page, context, browserName }) => {
  const network = browserName === 'chromium' ? await context.newCDPSession(page) : null
  const offlineState = async () => {
    // Chromium resets navigator.onLine on a SW-served navigation even while
    // Playwright continues blocking network traffic. Reapply only that signal.
    await network?.send('Network.overrideNetworkState', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  }
  const visitOffline = async (path: string, selector: string) => {
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    await offlineState()
    await waitForMount(page, selector)
  }
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('m3n:playback-tone', 'piano'))
  await page.goto('/tools')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await expect(page.getByText(/正在准备.*离线|已可离线使用/)).toHaveCount(0)
  // Catalog checks inspect shipped resources; music tests use a synthetic score.
  const source = '{title="Offline exercise"}\n{key=C} {4/4} {120qpm}\nN: 1 2 3 4 | 4 3 2 1 |||'
  await page.evaluate(source => localStorage.setItem('m3n:local-scores', JSON.stringify([{ id: 'local-offline-test', source, createdAt: new Date().toISOString() }])), source)
  await context.setOffline(true)
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  await visitOffline('/scores', '.score-card')
  await expect(page.locator('.score-card').first()).toBeVisible()
  await visitOffline('/works', '.score-card')
  await expect(page.locator('.score-card').first()).toBeVisible()
  await visitOffline('/tools/scales', '[role="img"]')
  await expect(page.getByRole('img', { name: /12 孔/ })).toBeVisible()
  await visitOffline('/tools/metronome', '.metronome-panel')
  await expect(page.getByRole('heading', { name: '节拍器', exact: true })).toBeVisible()
  await visitOffline('/?doc=manual', '.document-example')
  await expect(page.getByRole('heading', { name: 'M3N 手册', exact: true })).toBeVisible()
  await visitOffline('/editor/local-offline-test', '.cm-content')
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  await waitForEditor(page)
  await page.getByLabel('M3N source').fill(source.replace('Offline exercise', 'Offline edited'))
  await expect(page.getByRole('button', { name: '分享', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page).toHaveURL(/\/scores\/local-/)
  await waitForMount(page, '.score-reader svg')
  await expect(page.locator('.score-reader svg').first()).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await offlineState()
  await waitForMount(page, '.score-reader svg')
  await expect(page.locator('.score-reader svg').first()).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) if (request.url.includes('FluidR3-violin')) await cache.delete(request)
    }
  })
  await page.getByRole('button', { name: /选择音色/ }).click()
  const tones = page.getByRole('dialog', { name: '选择音色', exact: true })
  await expect(tones.getByRole('button', { name: '小提琴', exact: true })).toBeDisabled()
  await expect(tones.getByRole('button', { name: '吉他', exact: true })).toBeEnabled()
  await tones.getByRole('button', { name: '吉他', exact: true }).click()
  await expect(page.getByRole('button', { name: '选择音色，当前吉他', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.getByRole('button', { name: '谱式，当前简谱', exact: true }).click()
  await expect(page.locator('g.staff').first()).toBeAttached()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/\.png$/)
  await context.setOffline(false)
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await page.getByRole('button', { name: /选择音色/ }).click()
  await expect(page.getByRole('dialog', { name: '选择音色', exact: true }).getByRole('button', { name: '小提琴', exact: true })).toBeEnabled()
  expect(errors).toEqual([])
})
