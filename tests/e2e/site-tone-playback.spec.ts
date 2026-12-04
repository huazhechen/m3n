import { expect, test, type Page } from './fixtures'
import { openScoreSettings } from './score-settings'
import { waitForEditor } from './editor-state'
import { waitForMount } from './page-ready'

const toneScore = '{title="音色测试"}{key=C}{4/4}{360qpm}\nN: [1 3 5:h]^^ | [1 3 5:h]^^ |||\nB: [1d 3d 5d:h]^^ | [1d 3d 5d:h]^^ |'
test.beforeEach(async ({ page }) => {
  await page.addInitScript(source => localStorage.setItem('m3n:local-scores', JSON.stringify([
    { id: 'local-tone-test', source, createdAt: '2026-01-01' },
  ])), toneScore)
})

async function selectTone(page: Page, label: string) {
  await openScoreSettings(page, 'playback')
  await page.getByRole('button', { name: /^选择音色，当前/ }).click()
  await page.getByRole('dialog', { name: '选择音色', exact: true }).getByRole('button', { name: label, exact: true }).click()
}
async function ready(page: Page) {
  await waitForEditor(page)
  await expect(page.locator('.playback-loading-dialog')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.locator('.control-tone-status')).toHaveCount(0)
}

test('download has progress, cancellation and retry on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/local-tone-test', { waitUntil: 'domcontentloaded' })
  // Hold the selected sample download before its response headers arrive.
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/*FluidR3-piano-q8-*.sf3', async route => { await gate; await route.continue().catch(() => {}) })
  await selectTone(page, '钢琴')
  await expect(page.locator('.playback-loading-dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await waitForMount(page, '.playback-loading-dialog')
  const dialog = page.getByRole('dialog', { name: '加载钢琴音色', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('progressbar', { name: '音色下载进度' })).not.toHaveAttribute('value')
  await dialog.getByRole('button', { name: '取消加载' }).click()
  await ready(page)
  release()
  await page.unroute('**/*FluidR3-piano-q8-*.sf3')
  await openScoreSettings(page, 'playback')
  await expect(page.getByRole('button', { name: '选择音色，当前合成', exact: true })).toBeVisible()
  await page.route('**/*FluidR3-piano-q8-*.sf3', route => route.abort())
  await selectTone(page, '钢琴')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(page.locator('.control-tone-status')).toContainText('无法加载音色')
  await page.unroute('**/*FluidR3-piano-q8-*.sf3')
  await openScoreSettings(page, 'playback')
  await page.getByRole('button', { name: '重试加载音色' }).click()
  await ready(page)
  await openScoreSettings(page, 'playback')
  await expect(page.getByRole('button', { name: '选择音色，当前钢琴', exact: true })).toBeVisible()
})

async function auditFinalOutput(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('m3n:playback-tone', 'piano')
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
    const NativeNode = window.AudioWorkletNode
    const audit = { peak: 0, rms: 0, limiters: 0, samples: 0 }
    Object.assign(window, { loudnessAudit: audit })
    window.AudioWorkletNode = class extends NativeNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options)
        if (name !== 'm3n-output-limiter') return
        const analyser = context.createAnalyser()
        analyser.fftSize = 2048
        this.connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        audit.limiters++
        const timer = window.setInterval(() => {
          if (context.state === 'closed') { clearInterval(timer); return }
          analyser.getFloatTimeDomainData(samples)
          audit.samples++
          audit.peak = Math.max(audit.peak, ...samples.map(Math.abs))
          audit.rms = Math.max(audit.rms, Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length))
        }, 10)
      }
    }
  })
}
async function startAuditedPlayback(page: Page) {
  // Start on the second dense chord; count-in timing has a dedicated test.
  await page.keyboard.press('Escape')
  await page.locator('.score-paper g.measure').nth(1).click()
  await page.getByRole('button', { name: '播放', exact: true }).click()
  // Measure the instrument, after the audible count-in has finished.
  await expect(page.locator('.score-paper .is-playing-measure').first()).toBeAttached()
  await page.evaluate(() => {
    const audit = Reflect.get(window, 'loudnessAudit')
    audit.peak = 0; audit.rms = 0; audit.samples = 0
  })
}

test('lazy piano unlocks on gestures, and piano and synth both produce limited audible output', async ({ page }) => {
  await auditFinalOutput(page)
  await page.goto('/editor/local-tone-test', { waitUntil: 'domcontentloaded' })
  await waitForEditor(page)
  await expect(page.locator('.score-paper [data-m3n-role="voice-connector"]').first()).toBeAttached()
  await expect(page.locator('.editor-render-diagnostics')).toHaveCount(0)
  for (const label of ['钢琴', '合成']) {
    if (label === '合成') { await selectTone(page, label); await ready(page) }
    await startAuditedPlayback(page)
    await page.waitForFunction(() => {
      const audit = Reflect.get(window, 'loudnessAudit')
      return audit.rms > 0.05 && audit.samples >= 25
    })
    const dense = await page.evaluate(() => Reflect.get(window, 'loudnessAudit'))
    console.log(`${label} dense output`, JSON.stringify(dense))
    expect(dense.limiters).toBe(1)
    expect(dense.peak).toBeLessThanOrEqual(0.941)
    await page.getByRole('button', { name: '暂停', exact: true }).click()
    if (label === '钢琴') {
      await page.evaluate(() => Reflect.get(window, 'interruptTestAudio')())
      await page.getByRole('button', { name: '播放', exact: true }).click()
      await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible()
      await expect.poll(() => page.evaluate(() => Reflect.get(window, 'testAudioStates')()), { intervals: [20, 40, 80, 100] }).toEqual(['running'])
      await page.getByRole('button', { name: '暂停', exact: true }).click()
    }
  }
})
