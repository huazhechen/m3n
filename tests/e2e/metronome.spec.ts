import { expect, test } from '@playwright/test'

test('metronome adjusts tempo, meter and accents during playback', async ({ page }) => {
  await page.addInitScript(() => {
    const events: { duration: number; loop: boolean; tones: number[][] }[] = []
    Object.assign(window, { metronomeEvents: events })
    const original = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const source = original.call(this)
      const start = source.start.bind(source)
      source.start = (when = 0, offset = 0) => {
        const buffer = source.buffer!
        const data = buffer.getChannelData(0)
        events.push({ duration: buffer.duration, loop: source.loop, tones: [0, .5, 1].map(time => Array.from(data.slice(Math.round(time * buffer.sampleRate), Math.round(time * buffer.sampleRate) + 100))) })
        start(when, offset)
      }
      return source
    }

  })
  await page.goto('/tools/metronome')
  await expect(page.getByRole('group', { name: '拍型' }).getByRole('button')).toHaveText(['2 拍', '3 拍', '4 拍', '6 拍'])
  const tempo = page.getByRole('slider', { name: '速度', exact: true })
  await tempo.fill('120')
  await expect(page.getByLabel('当前速度')).toHaveText('120')
  await page.getByRole('button', { name: '3 拍', exact: true }).click()
  const beats = page.getByRole('group', { name: '每拍声音设置' }).getByRole('button')
  await expect(beats).toHaveCount(3)
  await expect(beats.first()).toHaveAttribute('data-sound', 'strong')
  await expect(beats.nth(1)).toHaveAttribute('data-sound', 'weak')
  await beats.nth(1).click()
  await expect(beats.nth(1)).toHaveAttribute('data-sound', 'silent')
  await beats.nth(1).click()
  await expect(beats.nth(1)).toHaveAttribute('data-sound', 'strong')
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const sounds = await page.evaluate(() => (window as unknown as { metronomeEvents: { duration: number; loop: boolean; tones: number[][] }[] }).metronomeEvents)
  expect(sounds).toHaveLength(1)
  expect(sounds[0]!.loop).toBe(true)
  expect(sounds[0]!.duration).toBeCloseTo(1.5, 3)
  expect(sounds[0]!.tones[0]).toEqual(sounds[0]!.tones[1])
  expect(sounds[0]!.tones[0]).not.toEqual(sounds[0]!.tones[2])
  await beats.nth(1).click()
  await expect(beats.nth(1)).toHaveAttribute('data-sound', 'weak')
  await beats.nth(1).click()
  await expect(beats.nth(1)).toHaveAttribute('data-sound', 'silent')
  await tempo.fill('240')
  await expect.poll(() => page.evaluate(() => (window as unknown as { metronomeEvents: { duration: number }[] }).metronomeEvents.at(-1)!.duration)).toBeCloseTo(.75, 3)
  await page.getByRole('button', { name: '6 拍', exact: true }).click()
  await expect(beats).toHaveCount(6)
  await expect(beats.nth(3)).toHaveAttribute('data-sound', 'strong')
  await expect(page.getByLabel('今日练习时长')).not.toHaveText('00:00:00')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.locator('[data-active=true]')).toHaveCount(0)
  await expect(page.getByLabel('今日练习时长')).not.toHaveText('00:00:00')
  const saved = await page.evaluate(() => localStorage.getItem('m3n:metronome-practice-v1'))
  await page.reload()
  expect(await page.evaluate(() => localStorage.getItem('m3n:metronome-practice-v1'))).toBe(saved)
  await expect(page.getByLabel('累计练习时长')).not.toHaveText('00:00:00')
  await page.getByText('每日记录', { exact: true }).click()
  await expect(page.locator('.practice-history li')).toHaveCount(1)
})

test('iPad desktop mode plays a native audible loop without Web Audio', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })
    Object.defineProperty(window, 'AudioContext', { value: class { constructor() { throw new Error('Web Audio suspended') } } })
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      Object.assign(window, { metronomeAudio: this })
      return original.call(this)
    }
  })
  await page.goto('/tools/metronome')
  await page.getByRole('slider', { name: '速度', exact: true }).fill('120')
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const nativeState = () => page.evaluate(() => {
    const audio = (window as unknown as { metronomeAudio: HTMLAudioElement }).metronomeAudio
    return { loop: audio.loop, paused: audio.paused, muted: audio.muted, duration: audio.duration, time: audio.currentTime, src: audio.src }
  })
  await expect.poll(async () => (await nativeState()).time).toBeGreaterThan(.2)
  expect(await nativeState()).toMatchObject({ loop: true, paused: false, muted: false, duration: 60 })
  expect((await nativeState()).src).toMatch(/^blob:/)
  const beats = page.getByRole('group', { name: '每拍声音设置' }).getByRole('button')
  const before = (await nativeState()).src
  await beats.first().click()
  await beats.first().click()
  await expect(beats.first()).toHaveAttribute('data-sound', 'silent')
  await expect.poll(async () => (await nativeState()).src).not.toBe(before)
  await expect(page.getByLabel('今日练习时长')).not.toHaveText('00:00:00')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  expect((await nativeState()).paused).toBe(true)
})

test('metronome transfers real audio to native media in background and back to Web Audio', async ({ page }) => {
  await page.addInitScript(() => {
    const contexts: AudioContext[] = []
    Object.assign(window, { metronomeContexts: contexts, metronomeGains: [] as GainNode[], metronomeHidden: false })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => (window as unknown as { metronomeHidden: boolean }).metronomeHidden })
    const NativeContext = AudioContext
    window.AudioContext = class extends NativeContext {
      constructor(options?: AudioContextOptions) { super(options); contexts.push(this) }
      createGain() {
        const gain = super.createGain()
        ;(window as unknown as { metronomeGains: GainNode[] }).metronomeGains.push(gain)
        return gain
      }
    }
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      Object.assign(window, { metronomeAudio: this })
      return original.call(this)
    }
  })
  await page.goto('/tools/metronome')
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const mediaPaused = () => page.evaluate(() => (window as unknown as { metronomeAudio: HTMLAudioElement }).metronomeAudio.paused)
  const audibleOutputs = () => page.evaluate(() => {
    const state = window as unknown as { metronomeAudio: HTMLAudioElement; metronomeGains: GainNode[] }
    return { native: !state.metronomeAudio.paused && !state.metronomeAudio.muted, web: state.metronomeGains[0]!.gain.value > 0 }
  })
  await expect.poll(mediaPaused).toBe(true)
  await expect.poll(audibleOutputs).toEqual({ native: false, web: true })
  await page.evaluate(async () => {
    const state = window as unknown as { metronomeHidden: boolean; metronomeContexts: AudioContext[] }
    state.metronomeHidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await state.metronomeContexts[0]!.suspend()
  })
  await expect.poll(mediaPaused).toBe(false)
  await expect.poll(audibleOutputs).toEqual({ native: true, web: false })
  await page.waitForTimeout(1200)
  await expect(page.getByLabel('今日练习时长')).not.toHaveText('00:00:00')
  await page.evaluate(() => {
    Object.assign(window, { metronomeHidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(mediaPaused).toBe(true)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect.poll(audibleOutputs).toEqual({ native: false, web: true })
  expect(await page.evaluate(() => (window as unknown as { metronomeContexts: AudioContext[] }).metronomeContexts[0]!.state)).toBe('running')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.getByRole('button', { name: '开始', exact: true })).toBeVisible()
  await expect.poll(audibleOutputs).toEqual({ native: false, web: false })
})
