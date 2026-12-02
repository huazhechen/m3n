import type { Page } from '@playwright/test'

export async function waitForEditor(page: Page, allowRenderError = false) {
  const drawing = allowRenderError ? '.score-paper svg, .render-message' : '.score-paper svg'
  await page.waitForFunction(drawing =>
    document.querySelector(drawing) !== null
    && document.querySelector('.score-paper[aria-busy="true"], .editor-analysis-status, .playback-loading-dialog[open]') === null,
  drawing, { timeout: 30_000 })
}
