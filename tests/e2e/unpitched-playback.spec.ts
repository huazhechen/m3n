import { expect, test } from '@playwright/test'
import { waitForEditor } from './editor-state'

test('X uses a softer side-stick sample at each written onset with the metronome disabled', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:playback-tone', 'synth')
    localStorage.setItem('m3n:metronome-enabled', '0')
    const hits: { at: number; length: number; energy: number }[] = []
    Object.assign(window, { unpitchedHits: hits })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (at = 0, offset = 0, duration?: number) {
      const data = this.buffer?.getChannelData(0)
      if (data) hits.push({ at, length: data.length, energy: data.reduce((sum, value) => sum + value * value, 0) })
      if (duration === undefined) start.call(this, at, offset)
      else start.call(this, at, offset, duration)
    }
  })
  await page.goto('/editor')
  await page.getByLabel('M3N source').fill('{4/4}{240qpm}\nN: X (X X) X 0 |||')
  await waitForEditor(page)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  const hits = () => page.evaluate(() => (window as unknown as { unpitchedHits: { at: number; length: number; energy: number }[] }).unpitchedHits)
  // Three startup clicks plus the four X attacks. No regular metronome beats.
  await expect.poll(async () => (await hits()).length).toBe(7)
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  const recorded = await hits()
  expect(recorded).toHaveLength(7)
  expect(recorded[0]!.energy).toBeGreaterThan(0)
  for (const hit of recorded.slice(3)) {
    expect(hit.length).toBe(recorded[3]!.length)
    expect(hit.energy).toBe(recorded[3]!.energy)
    expect(hit.energy).toBeLessThan(recorded[0]!.energy)
  }
  const attacks = recorded.slice(3)
  for (const [index, offset] of [0, .25, .375, .5].entries()) expect(attacks[index]!.at - attacks[0]!.at).toBeCloseTo(offset, 1)
})
