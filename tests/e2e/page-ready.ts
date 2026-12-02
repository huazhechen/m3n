import type { Page } from '@playwright/test'

/** Wait on the browser's render ticks for a lazy route to mount. Subsequent
 * locator assertions still check visibility, accessibility and user actions. */
export async function waitForMount(page: Page, selector: string) {
  await page.waitForFunction(selector => document.querySelector(selector) !== null, selector, { timeout: 10_000 })
}
