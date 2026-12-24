import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const directory = new URL('../src/assets/tunings/', import.meta.url)
await mkdir(directory, { recursive: true })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 618, height: 588 }, deviceScaleFactor: 4 })
  await page.goto(process.argv[2] || 'http://localhost:8787/score/tunes')
  const diagrams = page.locator('article .tuning-diagram img')
  await diagrams.first().waitFor()
  const sources = await diagrams.evaluateAll(images => images.map(img => ({
    source: img.src, tuning: img.closest('figure').dataset.tuning,
  })))
  for (const { source, tuning } of sources) {
    if (!/^[a-z0-9-]+$/.test(tuning || '')) throw new Error(`Missing tuning for ${source}`)
    await page.goto(source)
    await page.screenshot({ path: fileURLToPath(new URL(`${tuning}.png`, directory)) })
  }
} finally {
  await browser.close()
}
