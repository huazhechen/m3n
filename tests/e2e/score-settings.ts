import { expect, type Page } from '@playwright/test'
import { waitForEditor } from './editor-state'

export async function openScoreSettings(page: Page, kind: 'reading' | 'playback' = 'reading') {
  const loading = page.getByRole('button', { name: '后台加载', exact: true })
  if (await loading.isVisible()) await page.keyboard.press('Escape')
  await waitForEditor(page, true)
  const reader = /\/(?:scores|works)\/[^/]+\/?$/.test(new URL(page.url()).pathname)
  if (reader) await expect(page.locator('.reader-top-nav')).toBeVisible()
  const label = reader ? (kind === 'reading' ? '更多乐谱操作' : '播放设置') : '乐谱设置'
  const panel = page.getByRole('dialog', { name: label, exact: true })
  if (!await panel.isVisible()) {
    await page.getByRole('button', { name: reader && kind === 'reading' ? '更多' : label, exact: true }).click()
  }
}

export async function selectNotationMode(page: Page, label: '简谱' | '五线谱') {
  await waitForEditor(page, true)
  if (await page.locator('.reader-top-nav').count()) {
    await page.keyboard.press('Escape')
    const button = page.locator('.reader-top-nav').getByRole('button', { name: /^谱式，当前/ })
    if (await button.getAttribute('aria-label') !== `谱式，当前${label}`) await button.click()
    return
  }
  await openScoreSettings(page)
  await page.getByRole('button', { name: /^选择记谱方式，当前/ }).click()
  await page.getByRole('dialog', { name: '选择记谱方式', exact: true }).getByRole('button', { name: label, exact: true }).click()
}
