import { after } from 'node:test'
import { chromium } from '@playwright/test'
import { chromiumLaunchOptions } from './chromium-options.mjs'

// The test process owns Chromium. Each fixture gets a fresh context even
// when several audit files run in this same process.
let browser
after(async () => { await (await browser)?.close() })

export async function newBrowserTestPage() {
  browser ??= chromium.launch(chromiumLaunchOptions()).catch(error => {
    browser = undefined
    throw error
  })
  return (await browser).newPage()
}
