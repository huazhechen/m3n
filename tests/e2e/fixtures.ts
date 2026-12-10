import { test as base } from '@playwright/test'
import { chromiumLaunchOptions } from '../../tools/lib/chromium-options.mjs'

export * from '@playwright/test'

const workerOption = { scope: 'worker', option: true } as const

// Interaction tests start with a short score and continuous rendering.
// Pagination/width tests opt into paged rendering and its complete search.
// Dedicated notation/audio tests can override either choice with an init script.
export const test = base.extend<{ readerPreferences: void }>({
  // Keep the CLI's --headed override available when choosing the environment.
  headless: [true, workerOption],
  launchOptions: [async ({ browserName, headless }, provideOptions) => {
    await provideOptions(browserName === 'chromium' ? chromiumLaunchOptions({ headless }) : {})
  }, workerOption],
  readerPreferences: [async ({ context }, use) => {
    await context.addInitScript(() => {
      if (!localStorage.getItem('m3n:draft:new')) localStorage.setItem('m3n:draft:new', JSON.stringify({
        source: '{title="编辑测试"}{4/4}\nN: 1 2 3 4 |||', updatedAt: '2026-01-01',
      }))
      for (const [key, value] of [['m3n:notation-mode', 'movable'], ['m3n:playback-tone', 'synth'], ['m3n:render-mode', 'continuous']]) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
    })
    await use()
  }, { auto: true }],
})
