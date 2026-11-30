import { expect, test } from '@playwright/test'

test('reader switches listen/practice controls, preserves playback position and hides them in immersion', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:playback-tone', 'synth')
    localStorage.setItem('m3n:render-mode', 'continuous')
    localStorage.setItem('m3n:local-scores', JSON.stringify([{
      id: 'local-practice-test', source: '{title="Practice controls"}{4/4}{60qpm}\nN: 1 2 3 4 | 2 3 4 5 | 3 4 5 6 | 4 5 6 7 |||',
      createdAt: '2026-11-30T00:00:00Z',
    }]))
  })
  await page.goto('/scores/local-practice-test')
  await expect(page.locator('.score-paper svg').first()).toBeVisible()
  await expect(page.getByLabel('剩余时间')).toHaveText('−00:16')
  const mode = page.locator('.reader-mode-toggle')
  await expect(mode).toHaveAccessibleName('听谱，切换到练谱')
  await expect(mode.locator('.nav-action-label')).toHaveText('听谱')
  await expect(mode).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect(page.getByLabel('剩余时间')).not.toHaveText('−00:16', { timeout: 15000 })
  await mode.click()
  await expect(mode).toHaveAttribute('aria-pressed', 'true')
  const speed = page.getByRole('slider', { name: '节拍器速度', exact: true })
  await speed.fill('92')
  await expect(page.getByLabel('节拍器当前速度')).toHaveText('92 BPM')
  await expect(page.getByRole('button', { name: '启动节拍器', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '节拍器设置', exact: true }).click()
  const settings = page.getByRole('dialog', { name: '节拍器设置', exact: true })
  await expect(settings).toBeVisible()
  await settings.getByRole('button', { name: '3 拍', exact: true }).click()
  await settings.getByRole('button', { name: '开始', exact: true }).click()
  await expect(settings).not.toBeVisible()
  await expect(page.getByRole('button', { name: '暂停节拍器', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  await expect(mode).not.toBeVisible()
  await expect(page.locator('.control-transport')).not.toBeVisible()
  await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停节拍器', exact: true })).toBeVisible()
  await mode.click()
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  const remaining = await page.getByLabel('剩余时间').textContent()
  await page.waitForTimeout(1100)
  await expect(page.getByLabel('剩余时间')).toHaveText(remaining!)
  await mode.click()
  await expect(speed).toHaveValue('92')
  await expect(page.getByRole('button', { name: '启动节拍器', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '节拍器设置', exact: true }).click()
  await expect(settings.getByRole('group', { name: '每拍声音设置' }).getByRole('button')).toHaveCount(3)
  await settings.getByRole('button', { name: '关闭节拍器设置' }).click()
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1024 })
    await expect(mode).toBeVisible()
    await expect(mode).toHaveAccessibleName('练谱，切换到听谱')
    await expect(mode.locator('.nav-action-label')).toHaveText('练谱')
    if (width < 1024) await expect(mode.locator('.nav-action-label')).not.toBeVisible()
    else await expect(mode.locator('.nav-action-label')).toBeVisible()
    const practiceIcon = await mode.locator('svg').innerHTML()
    await mode.click()
    await expect(mode).toHaveAccessibleName('听谱，切换到练谱')
    await expect(mode.locator('.nav-action-label')).toHaveText('听谱')
    expect(await mode.locator('svg').innerHTML()).not.toBe(practiceIcon)
    await mode.click()
    expect(await mode.locator('svg').innerHTML()).toBe(practiceIcon)
    expect(await mode.evaluate(button => {
      const bounds = button.getBoundingClientRect()
      return [...button.children].filter(child => getComputedStyle(child).display !== 'none').every(child => {
        const childBounds = child.getBoundingClientRect()
        return childBounds.left >= bounds.left && childBounds.right <= bounds.right && childBounds.top >= bounds.top && childBounds.bottom <= bounds.bottom
      })
    })).toBe(true)
    await page.screenshot({ path: info.outputPath(`reader-mode-${width}.png`) })
    const bar = (await page.locator('.control-transport').boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(0)
    expect(bar.x + bar.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.screenshot({ path: info.outputPath('reader-practice.png') })
})

test.describe('touchscreen mode button', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } })
  test('keeps only the current icon even on a wide tablet', async ({ page }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem('m3n:local-scores', JSON.stringify([{
        id: 'local-touch-mode', source: '{title="Touch controls"}{4/4}\nN: 1 2 3 4 |||',
        createdAt: '2026-11-30T00:00:00Z',
      }]))
    })
    await page.goto('/scores/local-touch-mode')
    const mode = page.locator('.reader-mode-toggle')
    await expect(mode).toBeVisible()
    await expect(mode).toHaveAccessibleName('听谱，切换到练谱')
    await expect(mode.locator('svg')).toBeVisible()
    await expect(mode.locator('.nav-action-label')).not.toBeVisible()
    await mode.click()
    await expect(mode).toHaveAccessibleName('练谱，切换到听谱')
    await expect(mode.locator('svg')).toBeVisible()
    await expect(mode.locator('.nav-action-label')).not.toBeVisible()
    await page.screenshot({ path: info.outputPath('tablet-mode.png') })
  })
})
