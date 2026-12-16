import { expect, test } from './fixtures'
import { waitForMount } from './page-ready'
import { openScoreSettings } from './score-settings'

test('reading shortcuts share settings, persist preferences and detach when leaving the reader', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('m3n:local-scores')) {
      localStorage.setItem('m3n:local-scores', JSON.stringify([{
        id: 'local-keyboard', source: '{title="Keyboard"}{4/4}\nN: 1 2 3 4 | 4 3 2 1 |||', createdAt: '2026-12-01',
      }]))
      localStorage.setItem('m3n:notation-mode', 'staff')
      localStorage.setItem('m3n:compact-layout', '0')
      localStorage.setItem('m3n:measure-numbers', '0')
    }
  })
  await page.goto('/local-keyboard', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  const paper = page.locator('.score-paper')
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  for (const mode of ['movable', 'fixed', 'staff']) {
    await page.keyboard.press('Control+Shift+Digit1')
    await expect(paper).toHaveAttribute('data-notation-mode', mode)
    await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  }
  await openScoreSettings(page)
  await page.keyboard.press('Control+Shift+Digit2')
  await expect(paper).toHaveAttribute('data-compact-layout', 'true')
  await expect(page.getByRole('switch', { name: '小字号', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: '小字号', exact: true })).toHaveAttribute('title', /Ctrl\+Shift\+2/)
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  await page.keyboard.press('Control+Shift+Digit3')
  await expect(paper).toHaveAttribute('data-render-mode', 'paged')
  await expect(paper).not.toHaveAttribute('aria-busy', 'true')
  await paper.locator('svg').first().evaluate(node => node.setAttribute('data-keyboard-preserved', 'true'))
  await page.keyboard.press('Control+Shift+Digit4')
  await expect(paper).toHaveAttribute('data-measure-numbers', 'true')
  await expect(paper.locator('[data-keyboard-preserved]')).toHaveCount(1)
  expect(await page.evaluate(() => ['notation-mode', 'compact-layout', 'render-mode', 'measure-numbers'].map(key => localStorage.getItem(`m3n:${key}`))))
    .toEqual(['staff', '1', 'paged', '1'])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.score-paper svg')
  await expect(paper).toHaveAttribute('data-notation-mode', 'staff')
  await expect(paper).toHaveAttribute('data-compact-layout', 'true')
  await expect(paper).toHaveAttribute('data-render-mode', 'paged')
  await expect(paper).toHaveAttribute('data-measure-numbers', 'true')
  await page.getByRole('link', { name: '谱间', exact: true }).click()
  await expect(paper).toHaveCount(0)
  expect(await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', { code: 'Digit2', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    return event.defaultPrevented
  })).toBe(false)
})
