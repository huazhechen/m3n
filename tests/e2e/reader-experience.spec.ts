import { expect, test } from '@playwright/test'

const source = '{title="阅读交互谱例"}{key=C}{4/4}{96qpm}\n' + Array.from({ length: 12 }, (_, index) =>
  `N: 1 2 3 4 ${index === 11 ? '|||' : '|'}\nL: 春风花开`).join('\n---\n')
const scrollSource = '{title="滚动谱例"}{4/4}{60qpm}\nN: '
  + Array.from({ length: 16 }, (_, index) => `1^^ ${index === 15 ? '|||' : '|{br}'}`).join(' ')
const autoScrollSource = '{title="自动滚动谱例"}{4/4}{240qpm}\nN: '
  + Array.from({ length: 32 }, (_, index) => `1^^ ${index === 31 ? '|||' : '|{br}'}`).join(' ')

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ source, scrollSource, autoScrollSource }) => {
    localStorage.setItem('m3n:local-scores', JSON.stringify([
      { id: 'local-reader-test', source, createdAt: '2026-01-01' },
      { id: 'local-reader-other', source: '{title="另一谱例"}{4/4}\nN: 1 2 3 4 |||\nL: 春风花开', createdAt: '2026-01-01' },
      { id: 'local-reader-instrumental', source: '{4/4}\nN: 1 2 3 4 |||', createdAt: '2026-01-01' },
      { id: 'local-reader-scroll', source: scrollSource, createdAt: '2026-01-01' },
      { id: 'local-reader-auto-scroll', source: autoScrollSource, createdAt: '2026-01-01' },
    ]))
    localStorage.setItem('m3n:render-mode', 'paged')
    localStorage.setItem('m3n:notation-mode', 'movable')
    localStorage.setItem('m3n:show-lyrics', '0')
    localStorage.setItem('m3n:playback-tone', 'synth')
  }, { source, scrollSource, autoScrollSource })
})

async function ready(page: import('@playwright/test').Page) {
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect(page.locator('.score-paper')).not.toHaveAttribute('aria-busy', 'true')
}

async function toggleReading(page: import('@playwright/test').Page, name: string) {
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('switch', { name, exact: true }).click()
  await page.getByRole('button', { name: '更多', exact: true }).click()
}

test('lyrics toggle redraws both notations and preserves running playback', async ({ page }) => {
  await page.goto('/scores/local-reader-test')
  await ready(page)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  for (const notation of ['movable', 'staff']) {
    if (notation === 'staff') { await page.getByRole('button', { name: '谱式，当前简谱' }).click(); await ready(page) }
    await expect(page.locator('.score-paper [data-m3n-role="lyric"], .score-paper .verse').first()).toBeVisible()
    await page.locator('.score-paper svg').first().evaluate(node => node.setAttribute('data-old-drawing', 'true'))
    await toggleReading(page, '歌词')
    await ready(page)
    await expect(page.locator('.score-paper [data-old-drawing]')).toHaveCount(0)
    await expect(page.locator('.score-paper [data-m3n-role="lyric"], .score-paper .verse')).toHaveCount(0)
    await expect(page.locator('button[role="switch"][aria-label="歌词"]')).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
    await toggleReading(page, '歌词')
    await ready(page)
  }
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})

test('lyrics are temporary for each score and ignore the former global preference', async ({ page }) => {
  await page.goto('/scores/local-reader-test')
  await ready(page)
  const toggle = page.locator('button[role="switch"][aria-label="歌词"]')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggleReading(page, '歌词')
  await ready(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await page.evaluate(() => localStorage.getItem('m3n:show-lyrics'))).toBe('0')
  await page.goto('/scores/local-reader-other')
  await ready(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggleReading(page, '歌词')
  await ready(page)
  await page.reload()
  await ready(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.goto('/scores/local-reader-test')
  await ready(page)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.goto('/scores/local-reader-instrumental')
  await ready(page)
  await expect(toggle).toHaveCount(0)
})

test('immersive blank taps reveal controls; settings stay open and the bar auto hides', async ({ page }) => {
  await page.goto('/scores/local-reader-test')
  await ready(page)
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  const bar = page.locator('.control-transport')
  await expect(bar).toBeHidden()
  await page.locator('.score-paper').click({ position: { x: 5, y: 5 } })
  await expect(bar).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '播放设置' })).toBeVisible()
  await page.waitForTimeout(3800)
  await expect(bar).toBeVisible()
  await page.getByRole('button', { name: '播放设置', exact: true }).click()
  await page.locator('.score-paper').click({ position: { x: 5, y: 5 } })
  await expect(bar).toBeHidden({ timeout: 6000 })
  await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  await expect(bar).toBeVisible()
})

test('clicking a measure during immersive playback still seeks without leaving immersion', async ({ page }) => {
  await page.goto('/scores/local-reader-test')
  await ready(page)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.locator('.is-playing-measure').first()).toBeVisible({ timeout: 10000 })
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  const destination = page.locator('.score-paper g.measure').nth(5)
  const id = await destination.getAttribute('id')
  await destination.click()
  await expect(page.locator('.control-transport')).toBeVisible()
  await expect(page.locator(`g[id="${id}"]`)).toHaveClass(/is-playing-measure/)
  await expect(page.getByRole('button', { name: '退出沉浸浏览', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
})

for (const notation of ['movable', 'staff'] as const) {
  test(`paused immersive ${notation} reading seeks to clicked measures and resumes there`, async ({ page }) => {
    await page.goto('/scores/local-reader-test')
    await ready(page)
    if (notation === 'staff') {
      await page.getByRole('button', { name: '谱式，当前简谱' }).click()
      await ready(page)
    }
    await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
    for (const index of [5, 2]) {
      const destination = page.locator('.score-paper g.measure').nth(index)
      const id = await destination.getAttribute('id')
      await destination.click()
      await expect(page.locator('.control-transport')).toBeVisible()
      await expect(page.locator(`g[id="${id}"]`)).toHaveClass(/is-playing-measure/)
      await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
      await expect.poll(async () => Number(await page.getByRole('slider', { name: '播放位置', exact: true }).inputValue())).toBeGreaterThan(0)
      await page.getByRole('button', { name: '播放', exact: true }).click()
      await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
      await expect(page.locator(`g[id="${id}"]`)).toHaveClass(/is-playing-measure/)
      await page.getByRole('button', { name: '暂停', exact: true }).click()
    }
    await expect(page.getByRole('button', { name: '退出沉浸浏览', exact: true })).toBeVisible()
  })
}

test('manual scrolling offers return only outside the playing position and hides it on scrolling back', async ({ page }) => {
  await page.goto('/scores/local-reader-scroll')
  await ready(page)
  await toggleReading(page, '分页')
  await ready(page)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect(page.locator('.is-playing-measure').first()).toBeVisible({ timeout: 10000 })
  await page.mouse.move(200, 250)
  const scrollY = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 16)
  const resume = page.getByRole('button', { name: '回到播放位置', exact: true })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY)
  await expect(resume).toHaveCount(0)
  // The second beat of this synthetic whole note is a horizontal sustain stroke.
  await expect.poll(() => page.locator('.score-paper .note.is-playing').evaluateAll(nodes =>
    nodes.some(node => { const rect = node.getBoundingClientRect(); return rect.width > 0 && rect.height === 0 }),
  ), { timeout: 10000 }).toBe(true)
  await expect(resume).toHaveCount(0)
  await page.mouse.wheel(0, 600)
  await expect(resume).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(resume).toHaveCount(0)
  await page.mouse.wheel(0, 600)
  await expect(resume).toBeVisible()
  await resume.click()
  await expect(resume).toHaveCount(0)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
})

for (const notation of ['movable', 'staff']) {
  test(`follows row exits after gestures and waits for playback to catch a scrolled viewport (${notation})`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 400 })
    await page.goto('/scores/local-reader-auto-scroll')
    await ready(page)
    await toggleReading(page, '分页')
    if (notation === 'staff') await page.getByRole('button', { name: '谱式，当前简谱' }).click()
    await ready(page)
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect(page.locator('.note.is-playing').first()).toBeVisible({ timeout: 10000 })
    await page.mouse.move(200, 180)
    await page.mouse.wheel(0, 16)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    const initial = await page.evaluate(() => window.scrollY)
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15000 }).toBeGreaterThan(initial + 20)
    // Moving the current row above the viewport must not pull the reader back.
    await page.evaluate(() => {
      const row = document.querySelector('g.is-playing-measure')!.closest('g.system')!
      window.scrollBy(0, row.getBoundingClientRect().bottom + 24)
    })
    const ahead = await page.evaluate(() => window.scrollY)
    await expect(page.getByRole('button', { name: '回到播放位置', exact: true })).toBeVisible()
    await page.waitForTimeout(1200)
    expect(await page.evaluate(() => window.scrollY)).toBe(ahead)
    // Natural playback enters the visible rows, then scrolls again on a later exit.
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15000 }).toBeGreaterThan(ahead + 10)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  })
}

test('only counts in from the beginning, not from a selected measure or a mid-score resume', async ({ page }) => {
  await page.goto('/scores/local-reader-test')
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
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'readerCueCount'))).toBeGreaterThan(0)
  await expect(page.locator('.is-playing-measure').first()).toBeVisible({ timeout: 10000 })
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.locator('.score-paper g.measure').nth(5).click()
  await page.evaluate(() => Reflect.set(window, 'readerCueCount', 0))
  for (let pass = 0; pass < 2; pass++) {
    const progress = page.locator('.playback-progress input[aria-hidden="true"]')
    const start = Number(await progress.inputValue())
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThan(start)
    expect(await page.evaluate(() => Reflect.get(window, 'readerCueCount'))).toBe(0)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
  }
  await page.locator('.score-paper g.measure').first().click()
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'readerCueCount'))).toBeGreaterThan(0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})

test.describe('touch reader', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('keeps the header compact and all reading switches in More', async ({ page }) => {
    await page.goto('/scores/local-reader-test')
    await ready(page)
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.locator('.reader-title')).toHaveCount(0)
      const header = (await page.locator('.reader-top-nav').boundingBox())!
      expect(header.height).toBeLessThanOrEqual(46)
      const bar = (await page.locator('.control-transport').boundingBox())!
      expect(bar.height).toBeLessThanOrEqual(48)
      const play = (await page.locator('.control-transport .playback-toggle').boundingBox())!
      expect(Math.abs(play.x - bar.x)).toBeLessThan(1)
      expect(Math.abs(play.y - bar.y)).toBeLessThan(1)
      expect(Math.abs(play.height - bar.height)).toBeLessThan(1)
      for (const target of await page.locator('.control-transport button, .control-transport input:not(.playback-progress-accessible)').all()) {
        const bounds = (await target.boundingBox())!
        expect(bounds.width).toBeGreaterThanOrEqual(44)
        expect(bounds.height).toBeGreaterThanOrEqual(44)
        expect(bounds.y).toBeGreaterThanOrEqual(bar.y)
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(bar.y + bar.height)
      }
      await expect(page.locator('.reader-top-nav button')).toHaveCount(3)
      await expect(page.locator('.reader-top-nav [role="switch"]')).toHaveCount(0)
      await page.getByRole('button', { name: '更多', exact: true }).click()
      const menu = page.getByRole('dialog', { name: '更多乐谱操作', exact: true })
      await expect(menu.locator('hr')).toHaveCount(1)
      expect(await menu.locator('[role="switch"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(['分页', '屏幕常亮', '小节号', '歌词'])
      const toggle = page.locator('button[role="switch"][aria-label="歌词"]')
      await expect(toggle).toBeVisible()
      const box = (await toggle.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.getByRole('button', { name: '更多', exact: true }).click()
    }
    await page.screenshot({ path: '.tmp/reader-mobile.png' })
  })
})
