import { expect, test } from './fixtures'
import { DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound } from '../../src/lib/sight-reading'
import { sightReadingAnswerLabel, sightReadingHarmonica } from '../../src/lib/harmonica-sight-reading'
import type { Locator, Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true })

test('matches harmonica holes to the selected range and shows results on one screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.addInitScript(() => {
    Math.random = () => .5
    const NativeNode = window.AudioWorkletNode
    const audit = { peak: 0 }
    Object.assign(window, { practiceAudio: audit })
    window.AudioWorkletNode = class extends NativeNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options)
        if (name !== 'm3n-output-limiter') return
        const analyser = context.createAnalyser()
        analyser.fftSize = 512
        this.connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        const timer = window.setInterval(() => {
          if (context.state === 'closed') { clearInterval(timer); return }
          analyser.getFloatTimeDomainData(samples)
          audit.peak = Math.max(audit.peak, ...samples.map(Math.abs))
        }, 10)
      }
    }
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await expect(page.getByRole('heading', { name: '五线谱视奏' })).toBeVisible()
  const start = page.getByRole('button', { name: '开始练习' })
  await expectFits(page, start)
  const range = page.getByLabel('音域')
  await expect(range).toHaveValue('1')
  const labelMode = page.getByLabel('读谱方式')
  await expect(labelMode).toHaveValue('movable')
  const key = page.getByRole('combobox', { name: '调', exact: true })
  await expect(key.locator('option[value="C#"]')).toHaveText('C♯')
  await expect(key.locator('option[value$="m"]')).toHaveCount(0)
  await key.selectOption('C#')
  await range.selectOption('0')
  await range.selectOption('3')
  const tone = page.getByLabel('音色')
  await expect(tone).toHaveValue('harmonica')
  await tone.selectOption('flute')
  await page.getByLabel('复杂节奏').check()
  await page.getByLabel('临时升降号').check()
  const sample = page.waitForResponse(response => /FluidR3-flute-q8-.*\.sf3$/.test(response.url()) && response.ok())
  await start.click()

  const paper = page.getByRole('img', { name: '八小节练习谱' })
  const settings = {
    ...DEFAULT_SIGHT_READING_SETTINGS, key: 'C#', ledgerLines: 3, complexRhythm: true, accidentals: true,
  } as const
  const round = generateSightReadingRound(settings, () => .5)
  const chart = sightReadingHarmonica(settings)
  const staff = paper.locator('svg[data-notation="staff"]')
  await expect(staff).toBeVisible()
  await expect(paper.locator('g.measure')).toHaveCount(8)
  await expect(paper.locator('g.note[id]')).toHaveCount(round.answers.length)
  await expect(page.getByText('C♯ 调 · 1 = C♯ · 16 孔')).toBeVisible()
  const diagram = page.getByRole('group', { name: '半音阶口琴孔位' })
  const answerButton = (value: number) => diagram.locator(`button[data-degree="${value}"]`).first()
  const holeNumbers = diagram.locator('.sight-reading-holes')
  await expect(holeNumbers).toHaveText(chart.holes.join(''))
  const holePositions = await holeNumbers.locator('span').evaluateAll(holes => holes.map(hole => hole.getBoundingClientRect().x))
  expect(holePositions[5]! - holePositions[4]!).toBeCloseTo(holePositions[1]! - holePositions[0]!, 1)
  await expect(diagram.locator('button[data-midi="62"]')).toHaveCount(0)
  await expect(paper.locator('.sight-reading-current')).toHaveCount(1)
  await expect(paper.locator('.sight-reading-current .notehead text')).toHaveCSS('fill', 'rgb(0, 119, 110)')
  await expectFits(page, answerButton(7))
  expect((await staff.boundingBox())!.width).toBeLessThanOrEqual((await paper.locator('..').boundingBox())!.width)
  const logicalWidth = await staff.getAttribute('width')
  await page.setViewportSize({ width: 320, height: 420 })
  await expectFits(page, answerButton(7))
  await expect(paper.locator('g.system')).toHaveCount(4)
  await expect(staff).toHaveAttribute('width', logicalWidth!)
  await expectStaffFit(staff)

  const firstNote = await paper.locator('.sight-reading-current').getAttribute('id')
  const firstAnswer = round.answers[0]!
  const alteration = round.answers.find(answer => answer.accidental)!
  await page.keyboard.press(alteration.accidental === '#' ? '+' : '-')
  await expect(diagram.locator(`button[data-midi="${alteration.midi}"][data-degree="${alteration.degree}"]`).first()).toBeEnabled()
  await page.keyboard.press('=')
  await sample
  await expect(page.locator('.sight-reading-audio-status')).toHaveCount(0)
  await diagram.locator(`button[data-degree="${firstAnswer.degree}"]:not([data-midi="${firstAnswer.midi}"])`).first().tap()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'practiceAudio').peak)).toBeGreaterThan(0.015)
  await expect(page.getByRole('status').filter({ hasText: '八度不对，再试一次' })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', firstNote!)
  await expect(paper.locator('.sight-reading-retry')).toHaveCount(1)
  for (const [index, answer] of round.answers.entries()) {
    if (index === 1) await page.keyboard.press(String(answer.degree % 7 + 1))
    if (answer.accidental === '#') await page.keyboard.press('+')
    if (answer.accidental === 'b') await page.keyboard.press('-')
    await page.keyboard.press(String(answer.degree))
  }
  await expect(page.getByRole('heading', { name: '第 1 轮得分' })).toBeVisible()
  await expect(paper).toBeVisible()
  await expect(diagram).toHaveCount(0)
  const confirm = page.getByRole('button', { name: '下一组', exact: true })
  await expectFits(page, confirm)
  await page.getByRole('button', { name: '下一处' }).tap()
  await expect(page.getByRole('status')).toHaveText(/错音 2\/2 · 第 2 音/)
  await expect(paper.locator('.sight-reading-current')).not.toHaveAttribute('id', firstNote!)
  await page.setViewportSize({ width: 1600, height: 900 })
  await expectStaffFit(staff)
  await expect(staff).toHaveAttribute('width', logicalWidth!)
  await page.setViewportSize({ width: 640, height: 320 })
  await expectFits(page, confirm)
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('heading', { name: '第 1 轮', exact: true })).toBeVisible()
  await page.evaluate(() => { Math.random = () => .05 })
  await confirm.tap()
  await expect(page.getByRole('heading', { name: '第 2 轮', exact: true })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveCount(1)
  await expectFits(page, answerButton(7))
  await page.getByRole('button', { name: '调整设置' }).click()
  await expect(key).toHaveValue('C#')
  await expect(range).toHaveValue('3')
  await expect(tone).toHaveValue('flute')
  await expectFits(page, start)
  await labelMode.selectOption('fixed')
  await start.click()
  await expect(page.getByText('C♯ 调 · 固定调')).toBeVisible()
  await expect(diagram.getByRole('button', { name: /^4孔吹·松键，音名 B♯/ })).toBeEnabled()
  await expect(diagram.getByRole('button', { name: /唱名/ })).toHaveCount(0)
  const fixedRound = generateSightReadingRound(settings, () => .05)
  const firstLetter = sightReadingAnswerLabel(fixedRound.answers[0]!, 'fixed')[0]!
  await page.keyboard.press(firstLetter.toLowerCase())
  await expect(page.getByRole('status').filter({ hasText: '第 2 音' })).toBeVisible()
  await expectFits(page, diagram)

  await page.getByRole('button', { name: '调整设置' }).click()
  await key.selectOption('C')
  await range.selectOption('1')
  await page.getByLabel('临时升降号').uncheck()
  await start.click()
  await expect(page.getByText('C 调 · 固定调 · 12 孔')).toBeVisible()
  await expect(holeNumbers).toHaveText('1234567')
  await expect(diagram.getByRole('button', { name: /^1孔吹·松键，音名 C4/ })).toBeEnabled()
  await expectFits(page, diagram)
})

async function expectStaffFit(staff: Locator) {
  await expect(staff).toBeInViewport({ ratio: 1 })
  const fit = await staff.evaluate(element => {
    const svg = element as SVGSVGElement
    const box = svg.getBoundingClientRect()
    const viewport = svg.viewBox.baseVal
    const scale = svg.getScreenCTM()!.a
    return { scale, maximumScale: Math.min(box.width / viewport.width, box.height / viewport.height), width: viewport.width * scale }
  })
  expect(fit.scale).toBeGreaterThan(0)
  expect(fit.scale).toBeCloseTo(fit.maximumScale, 4)
  expect(fit.width).toBeLessThanOrEqual(720)
}

async function expectFits(page: Page, control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth - innerWidth,
    vertical: document.documentElement.scrollHeight - innerHeight,
  }))).toEqual({ horizontal: 0, vertical: 0 })
}
