import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test('metronome adjusts tempo, meter and accents during playback', async ({ page }) => {
  await page.addInitScript(() => {
    const durations: number[] = []
    Object.assign(window, { metronomeDurations: durations })
    const original = AudioContext.prototype.createBufferSource
    AudioContext.prototype.createBufferSource = function () {
      const source = original.call(this)
      const start = source.start.bind(source)
      source.start = (when = 0, offset = 0) => {
        if (source.loop && source.buffer) durations.push(source.buffer.duration)
        start(when, offset)
      }
      return source
    }
  })
  await page.goto('/tools/metronome', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.metronome-panel')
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
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const duration = () => page.evaluate(() => (Reflect.get(window, 'metronomeDurations') as number[]).at(-1))
  await expect.poll(duration, { intervals: [20, 40, 80, 100] }).toBeCloseTo(1.5, 3)
  await tempo.fill('240')
  await expect.poll(duration, { intervals: [25, 50, 100] }).toBeCloseTo(.75, 3)
  await page.getByRole('button', { name: '6 拍', exact: true }).click()
  await expect(beats).toHaveCount(6)
  await expect(beats.nth(3)).toHaveAttribute('data-sound', 'strong')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.locator('[data-active=true]')).toHaveCount(0)
  const saved = await page.evaluate(() => localStorage.getItem('m3n:metronome-practice-v1'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  expect(await page.evaluate(() => localStorage.getItem('m3n:metronome-practice-v1'))).toBe(saved)
  expect((Object.values(JSON.parse(saved ?? '{}')) as number[]).some(ms => ms > 0)).toBe(true)
  await expect(page.getByText('每日记录', { exact: true })).toHaveCount(0)
})

test('iPad home-screen mode keeps the status bar and plays a native audible loop without Web Audio', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)' })
    Object.defineProperty(navigator, 'standalone', { value: false })
    const match = window.matchMedia.bind(window)
    window.matchMedia = query => {
      const result = match(query)
      if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true })
      return result
    }
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })
    Object.defineProperty(window, 'AudioContext', { value: class { constructor() { throw new Error('Web Audio suspended') } } })
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      Object.assign(window, { metronomeAudio: this })
      return original.call(this)
    }
  })
  await page.setViewportSize({ width: 1133, height: 744 })
  await page.goto('/tools/metronome', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.metronome-panel')
  await expect(page.locator('html')).toHaveAttribute('data-ios-standalone', '')
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').height)).toBe('24px')
  expect((await page.locator('.top-nav').boundingBox())!.y).toBeGreaterThanOrEqual(24)
  await page.getByRole('slider', { name: '速度', exact: true }).fill('120')
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const nativeState = () => page.evaluate(() => {
    const audio = (window as unknown as { metronomeAudio: HTMLAudioElement }).metronomeAudio
    return { loop: audio.loop, paused: audio.paused, muted: audio.muted, duration: audio.duration, time: audio.currentTime, src: audio.src }
  })
  await expect.poll(async () => (await nativeState()).time, { intervals: [20, 40, 80, 100] }).toBeGreaterThan(.2)
  expect(await nativeState()).toMatchObject({ loop: true, paused: false, muted: false, duration: 60 })
  expect((await nativeState()).src).toMatch(/^blob:/)
  const beats = page.getByRole('group', { name: '每拍声音设置' }).getByRole('button')
  const before = (await nativeState()).src
  await beats.first().click()
  await beats.first().click()
  await expect(beats.first()).toHaveAttribute('data-sound', 'silent')
  await expect.poll(async () => (await nativeState()).src, { intervals: [20, 40, 80, 100] }).not.toBe(before)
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
  await page.goto('/tools/metronome', { waitUntil: 'domcontentloaded' })
  await waitForMount(page, '.metronome-panel')
  await page.getByRole('button', { name: '开始', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  const mediaPaused = () => page.evaluate(() => (window as unknown as { metronomeAudio: HTMLAudioElement }).metronomeAudio.paused)
  const audibleOutputs = () => page.evaluate(() => {
    const state = window as unknown as { metronomeAudio: HTMLAudioElement; metronomeGains: GainNode[] }
    return { native: !state.metronomeAudio.paused && !state.metronomeAudio.muted, web: state.metronomeGains[0]!.gain.value > 0 }
  })
  await expect.poll(mediaPaused, { intervals: [20, 40, 80, 100] }).toBe(true)
  await expect.poll(audibleOutputs, { intervals: [20, 40, 80, 100] }).toEqual({ native: false, web: true })
  await page.evaluate(async () => {
    const state = window as unknown as { metronomeHidden: boolean; metronomeContexts: AudioContext[] }
    state.metronomeHidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await state.metronomeContexts[0]!.suspend()
  })
  await expect.poll(mediaPaused, { intervals: [20, 40, 80, 100] }).toBe(false)
  await expect.poll(audibleOutputs, { intervals: [20, 40, 80, 100] }).toEqual({ native: true, web: false })
  await page.evaluate(() => {
    Object.assign(window, { metronomeHidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(mediaPaused, { intervals: [20, 40, 80, 100] }).toBe(true)
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
  await expect.poll(audibleOutputs, { intervals: [20, 40, 80, 100] }).toEqual({ native: false, web: true })
  expect(await page.evaluate(() => (window as unknown as { metronomeContexts: AudioContext[] }).metronomeContexts[0]!.state)).toBe('running')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.getByRole('button', { name: '开始', exact: true })).toBeVisible()
  await expect.poll(audibleOutputs, { intervals: [20, 40, 80, 100] }).toEqual({ native: false, web: false })
})
