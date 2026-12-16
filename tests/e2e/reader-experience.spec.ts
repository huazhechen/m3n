import { expect, test } from './fixtures'
import { openScoreSettings, selectNotationMode } from './score-settings'
import { waitForMount } from './page-ready'

const source = '{title="阅读交互谱例"}{key=C}{4/4}{360qpm}\nN: '
  + Array.from({ length: 10 }, (_, index) => `1 2 3 4 ${index === 9 ? '|||' : '|'}`).join(' ')
  + '\nL: ' + '春风花开'.repeat(10)
const autoScrollSource = '{title="自动滚动谱例"}{1/8}{360qpm}\nN: '
  + Array.from({ length: 40 }, (_, index) => `(1) ${index === 39 ? '|||' : '|{br}'}`).join(' ')

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ source, autoScrollSource }) => {
    localStorage.setItem('m3n:local-scores', JSON.stringify([
      { id: 'local-reader-test', source, createdAt: '2026-01-01' },
      { id: 'local-reader-auto-scroll', source: autoScrollSource, createdAt: '2026-01-01' },
    ]))
    localStorage.setItem('m3n:render-mode', 'continuous')
    localStorage.setItem('m3n:notation-mode', 'movable')
    localStorage.setItem('m3n:show-lyrics', '0')
    localStorage.setItem('m3n:playback-tone', 'synth')
  }, { source, autoScrollSource })
})

async function ready(page: import('@playwright/test').Page) {
  await waitForMount(page, '.score-paper:not([aria-busy="true"]) svg')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
}

async function toggleReading(page: import('@playwright/test').Page, name: string) {
  await openScoreSettings(page, name === '力度' ? 'playback' : 'reading')
  await page.getByRole('switch', { name, exact: true }).click()
  await page.keyboard.press('Escape')
}

test('staff reading preserves playback through settings changes and supports seeking in immersion', async ({ page }) => {
  await page.goto('/local-reader-test', { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.locator('.score-paper g.measure').nth(1).click()
  const cursor = page.locator('.score-paper .score-time-cursor')
  await expect(cursor).toHaveCount(1)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await page.locator('.score-paper svg').first().evaluate(node => node.setAttribute('data-expression-drawing', 'true'))
  await toggleReading(page, '力度')
  await expect(page.locator('button[role="switch"][aria-label="力度"]')).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('.score-paper [data-expression-drawing]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await selectNotationMode(page, '固定调')
  await ready(page)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await selectNotationMode(page, '五线谱')
  await ready(page)
  await toggleReading(page, '小字号')
  await ready(page)
  await expect(page.locator('.score-paper')).toHaveAttribute('data-compact-layout', 'true')
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect(page.locator('.score-paper .verse').first()).toBeVisible()
  await page.locator('.score-paper svg').first().evaluate(node => node.setAttribute('data-old-drawing', 'true'))
  await toggleReading(page, '歌词')
  await ready(page)
  await expect(page.locator('.score-paper [data-old-drawing], .score-paper .verse')).toHaveCount(0)
  await expect(page.locator('button[role="switch"][aria-label="歌词"]')).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  {
    const index = 5
    const destination = page.locator('.score-paper g.measure').nth(index)
    const id = await destination.getAttribute('id')
    await destination.click()
    await expect(destination.locator('.score-time-cursor')).toHaveCount(1)
    await expect(page.locator('.control-transport')).toBeVisible()
    await expect(page.locator(`g[id="${id}"]`)).toHaveClass(/is-playing-measure/)
    await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
    await expect.poll(async () => Number(await page.getByRole('slider', { name: '播放位置', exact: true }).inputValue()), { intervals: [20, 40, 80, 100] }).toBeGreaterThan(0)
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
    await expect(page.locator(`g[id="${id}"]`)).toHaveClass(/is-playing-measure/)
    const next = page.locator('.score-paper g.measure').nth(index + 1)
    const nextId = await next.getAttribute('id')
    await next.click()
    await expect(page.locator(`g[id="${nextId}"]`)).toHaveClass(/is-playing-measure/)
    await expect(page.getByRole('button', { name: '退出沉浸浏览', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  }
  await page.locator('.score-paper g.measure').nth(2).click()
  await expect(page.locator('.score-paper .is-playing-measure')).toHaveAttribute('id', 'm3n-measure-1-3')
  await expect(page.getByRole('button', { name: '退出沉浸浏览', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  await page.clock.install()
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  const bar = page.locator('.control-transport')
  await expect(bar).toBeHidden()
  await page.locator('.score-paper').click({ position: { x: 5, y: 5 } })
  await expect(bar).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '播放设置' })).toBeVisible()
  // Native popover visibility changes before its toggle event updates React.
  await expect(page.getByRole('button', { name: '播放设置', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await page.clock.fastForward(3800)
  await expect(bar).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await page.locator('.score-paper').click({ position: { x: 5, y: 5 } })
  await page.clock.fastForward(4000)
  await expect(bar).toBeHidden()
  await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  await expect(bar).toBeVisible()
})

test('counts in only from the beginning and follows the playing row after manual scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 220 })
  await page.goto('/local-reader-auto-scroll', { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.evaluate(() => {
    Reflect.set(window, 'readerCueCount', 0)
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.matches('.startup-beat-highlight')) {
          Reflect.set(window, 'readerCueCount', Reflect.get(window, 'readerCueCount') + 1)
        }
      }
    }).observe(document.querySelector('.score-paper')!, { childList: true, subtree: true })
  })
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'readerCueCount')), { intervals: [20, 40, 100] }).toBeGreaterThan(0)
  await waitForMount(page, '.note.is-playing')
  await expect(page.locator('.note.is-playing').first()).toBeVisible({ timeout: 10000 })
  await page.mouse.move(200, 180)
  await page.mouse.wheel(0, 16)
  await expect.poll(() => page.evaluate(() => window.scrollY), { intervals: [20, 40, 80, 100] }).toBeGreaterThan(0)
  const initial = await page.evaluate(() => window.scrollY)
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15000, intervals: [50, 80, 100] }).toBeGreaterThan(initial + 20)
  // Moving the current row above the viewport must not pull the reader back.
  await page.evaluate(() => {
    const row = document.querySelector('g.is-playing-measure')!.closest('g.system')!
    window.scrollBy(0, row.getBoundingClientRect().bottom + 24)
  })
  const ahead = await page.evaluate(() => window.scrollY)
  await expect(page.getByRole('button', { name: '回到播放位置', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(ahead)
  // Natural playback enters the visible rows, then scrolls again on a later exit.
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15000, intervals: [50, 80, 100] }).toBeGreaterThan(ahead + 10)
  // The return action shares this real scroll flow, rather than starting another player.
  await page.evaluate(() => window.scrollBy(0, 400))
  const resume = page.getByRole('button', { name: '回到播放位置', exact: true })
  await expect(resume).toBeVisible()
  await resume.click()
  await expect(resume).toHaveCount(0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.locator('.score-paper g.measure').nth(5).click()
  await page.evaluate(() => Reflect.set(window, 'readerCueCount', 0))
  for (let pass = 0; pass < 2; pass++) {
    const progress = page.locator('.playback-progress input[aria-hidden="true"]')
    const start = Number(await progress.inputValue())
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect.poll(async () => Number(await progress.inputValue()), { intervals: [25, 50, 100] }).toBeGreaterThan(start)
    expect(await page.evaluate(() => Reflect.get(window, 'readerCueCount'))).toBe(0)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  }
})
