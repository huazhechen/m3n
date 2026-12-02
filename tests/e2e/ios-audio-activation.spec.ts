import { expect, test } from './fixtures'

test('unlocks audio before lazy piano loading and after interruption', async ({ page }) => {
  await page.addInitScript((tone) => {
    localStorage.setItem('m3n:playback-tone', tone)
    localStorage.setItem('m3n:local-scores', JSON.stringify([{ id: 'local-gesture-test',
      source: '{1/4}{240qpm}\nN: 1 | 2 | 3 | 4 | 1 | 2 | 3 | 4 |||', createdAt: '2026-01-01' }]))
    let inGesture = false
    for (const type of ['click', 'pointerdown']) {
      window.addEventListener(type, () => { inGesture = true }, true)
      window.addEventListener(type, () => { inGesture = false })
    }
    const NativeContext = window.AudioContext
    const contexts: AudioContext[] = []
    const unlocked = new WeakSet<AudioContext>()
    window.AudioContext = class extends NativeContext {
      constructor(options?: AudioContextOptions) { super(options); contexts.push(this) }
      resume() {
        // Enforce the iOS gesture requirement even when desktop WebKit permits autoplay.
        if (inGesture) unlocked.add(this)
        if (!unlocked.has(this)) return Promise.reject(new Error('Audio was not unlocked by a user gesture'))
        return super.resume()
      }
    }
    Object.assign(window, {
      interruptTestAudio: async () => {
        for (const context of contexts) { await context.suspend(); unlocked.delete(context) }
      },
      testAudioStates: () => contexts.map(context => context.state),
    })
  }, 'piano')
  await page.goto('/editor/local-gesture-test')
  await expect(page.locator('.score-paper g.note')).toHaveCount(8)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.locator('.score-paper .is-playing')).not.toHaveCount(0, { timeout: 30_000 })
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.evaluate(() => (window as unknown as { interruptTestAudio: () => Promise<void> }).interruptTestAudio())
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.locator('.score-paper .is-playing')).not.toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as unknown as { testAudioStates: () => string[] }).testAudioStates())).toEqual(['running'])
})
