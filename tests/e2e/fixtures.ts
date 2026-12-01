import { test as base } from '@playwright/test'

export * from '@playwright/test'

// Geometry and interaction tests choose their starting preferences explicitly.
// Dedicated notation/audio tests can override either choice with an init script.
export const test = base.extend<{ readerPreferences: void }>({
  readerPreferences: [async ({ context }, use) => {
    await context.addInitScript(() => {
      for (const [key, value] of [['m3n:notation-mode', 'movable'], ['m3n:playback-tone', 'synth']]) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
    })
    await use()
  }, { auto: true }],
})
