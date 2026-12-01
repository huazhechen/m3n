import { expect, test } from '@playwright/test'

test('reader opens metronome settings without replacing playback and keeps audio mutually exclusive', async ({ page }, info) => {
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
  await expect(page.getByLabel('剩余时间')).toHaveCount(0)
  const metronome = page.getByRole('button', { name: '节拍器', exact: true })
  await expect(metronome.locator('.nav-action-label')).toHaveText('节拍器')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  const transport = page.locator('.control-transport')
  const pause = transport.getByRole('button', { name: '暂停', exact: true })
  await expect(pause).toBeVisible()
  await metronome.click()
  const settings = page.getByRole('dialog', { name: '节拍器设置', exact: true })
  await expect(settings).toBeVisible()
  await expect(pause).toBeVisible()
  await settings.getByRole('slider', { name: '速度', exact: true }).fill('92')
  await settings.getByRole('button', { name: '3 拍', exact: true }).click()
  await settings.getByRole('button', { name: '开始', exact: true }).click()
  await expect(settings).not.toBeVisible()
  await expect(transport.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  await expect(transport.getByRole('button', { name: '乐谱设置', exact: true })).toBeVisible()
  await expect(transport.getByRole('slider', { name: '播放位置', exact: true })).toHaveCount(1)
  await metronome.click()
  await expect(settings.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect(settings.getByRole('slider', { name: '速度', exact: true })).toHaveValue('92')
  await expect(settings.getByRole('group', { name: '每拍声音设置' }).getByRole('button')).toHaveCount(3)
  await settings.getByRole('button', { name: '关闭节拍器设置' }).click()
  await page.getByRole('button', { name: '沉浸浏览', exact: true }).click()
  await expect(metronome).not.toBeVisible()
  await expect(transport).not.toBeVisible()
  await page.getByRole('button', { name: '退出沉浸浏览', exact: true }).click()
  await metronome.click()
  await expect(settings.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await settings.getByRole('button', { name: '关闭节拍器设置' }).click()
  await transport.getByRole('button', { name: '播放', exact: true }).click()
  await expect(pause).toBeVisible()
  await metronome.click()
  await expect(settings.getByRole('button', { name: '开始', exact: true })).toBeVisible()
  await expect(pause).toBeVisible()
  await settings.getByRole('button', { name: '关闭节拍器设置' }).click()
  await pause.click()
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1024 })
    await expect(metronome).toBeVisible()
    if (width < 1024) await expect(metronome.locator('.nav-action-label')).not.toBeVisible()
    else await expect(metronome.locator('.nav-action-label')).toBeVisible()
    await metronome.click()
    await expect(settings).toBeVisible()
    await expect(settings.getByRole('slider', { name: '速度', exact: true })).toHaveValue('92')
    await page.screenshot({ path: info.outputPath(`reader-metronome-${width}.png`) })
    await page.keyboard.press('Escape')
    await expect(settings).not.toBeVisible()
    const bar = (await transport.boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(0)
    expect(bar.x + bar.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test.describe('touchscreen metronome button', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } })
  test('opens settings with only the icon even on a wide tablet', async ({ page }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem('m3n:local-scores', JSON.stringify([{
        id: 'local-touch-mode', source: '{title="Touch controls"}{4/4}\nN: 1 2 3 4 |||',
        createdAt: '2026-11-30T00:00:00Z',
      }]))
    })
    await page.goto('/scores/local-touch-mode')
    const metronome = page.getByRole('button', { name: '节拍器', exact: true })
    await expect(metronome).toBeVisible()
    await expect(metronome.locator('svg')).toBeVisible()
    await expect(metronome.locator('.nav-action-label')).not.toBeVisible()
    await metronome.click()
    await expect(page.getByRole('dialog', { name: '节拍器设置', exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('tablet-metronome.png') })
  })
})
