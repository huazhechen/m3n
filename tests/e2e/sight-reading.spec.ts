import { expect, test } from './fixtures'
import { parseM3NDocument, scoreEventIds } from '@m3n/notation'
import { DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound, SIGHT_READING_RHYTHMS } from '../../src/lib/sight-reading'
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
  await expect(page.getByRole('region', { name: '五线谱视奏' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '五线谱视奏' })).toHaveCount(0)
  const start = page.getByRole('button', { name: '开始练习' })
  await expectFits(page, start)
  const range = page.getByRole('combobox', { name: '孔位', exact: true })
  await expect(range).toHaveValue('4')
  expect(await range.locator('option').allTextContents()).toEqual(['5–8 孔', '4–8 孔', '3–8 孔', '2–8 孔', '1–8 孔'])
  const labelMode = page.getByLabel('读谱方式')
  await expect(labelMode).toHaveValue('movable')
  const key = page.getByRole('button', { name: /^选择调性，当前/ })
  const keyDialog = page.getByRole('dialog', { name: '选择调性' })
  await expect(key).toHaveText('C')
  await key.click()
  await expect(keyDialog.getByRole('group', { name: '五度圈，大调' }).getByRole('button')).toHaveCount(12)
  await expect(keyDialog.getByRole('button', { name: 'C大调', exact: true })).toBeFocused()
  await keyDialog.getByRole('button', { name: 'D♭大调', exact: true }).click()
  await expect(keyDialog).toHaveCount(0)
  await range.selectOption('1')
  const tone = page.getByLabel('音色')
  await expect(tone).toHaveValue('harmonica')
  await tone.selectOption('flute')
  const rhythms = page.getByRole('button', { name: /^复杂节奏/ })
  const rhythmDialog = page.getByRole('dialog', { name: '复杂节奏' })
  await expect(rhythms).toHaveText(/仅四分音符/)
  await rhythms.click()
  await expect(rhythmDialog.getByRole('checkbox')).toHaveCount(6)
  await expect(rhythmDialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await rhythmDialog.getByLabel('附点').check()
  await page.keyboard.press('Escape')
  await expect(rhythmDialog).toHaveCount(0)
  await expect(rhythms).toBeFocused()
  await page.setViewportSize({ width: 568, height: 256 })
  await rhythms.click()
  await expect(rhythmDialog.getByLabel('附点')).not.toBeChecked()
  await expectFits(page, rhythmDialog)
  for (const option of SIGHT_READING_RHYTHMS) await rhythmDialog.getByLabel(option.label, { exact: true }).check()
  await rhythmDialog.getByRole('button', { name: '确认' }).click()
  await expect(rhythmDialog).toHaveCount(0)
  await expect(rhythms).toHaveText(/已选 6 项/)
  await page.setViewportSize({ width: 320, height: 480 })
  await expect(page.getByLabel('临时升降号')).toHaveCount(0)
  const sample = page.waitForResponse(response => /FluidR3-flute-q8-.*\.sf3$/.test(response.url()) && response.ok())
  await start.click()

  const paper = page.getByRole('img', { name: '八小节练习谱' })
  const settings = {
    ...DEFAULT_SIGHT_READING_SETTINGS, key: 'Db', firstHole: 1, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value),
  } as const
  const round = generateSightReadingRound(settings, () => .5)
  const chart = sightReadingHarmonica(settings)
  const staff = paper.locator('svg[data-notation="staff"]')
  await expect(staff).toBeVisible()
  await expect(paper.locator('g.measure')).toHaveCount(8)
  await expect(paper.locator('g.tupletNum').first()).toHaveText('3')
  const writtenEvents = [...scoreEventIds(parseM3NDocument(round.source))]
  const continuations = new Set(writtenEvents.flatMap(([event], index) => event.tie ? [writtenEvents[index + 1]![1]] : []))
  expect(continuations.size).toBeGreaterThan(0)
  await expect(paper.locator('g.tie')).toHaveCount(continuations.size)
  const engravedNotes = paper.locator('g.note[id]')
  await expect(engravedNotes).toHaveCount(round.answers.length + continuations.size)
  const attacks = (await engravedNotes.evaluateAll(notes => notes.map(note => note.id))).filter(id => !continuations.has(id))
  await expect(page.getByText('D♭ 调 · 1 = D♭ · 1–8 孔')).toBeVisible()
  const diagram = page.getByRole('group', { name: '半音阶口琴孔位' })
  const answerButton = (value: number) => diagram.locator(`button[data-degree="${value}"]`).first()
  const holeNumbers = diagram.locator('.sight-reading-holes')
  await expect(holeNumbers).toHaveText(chart.holes.join(''))
  await expect(diagram.getByText(/^(按吹|吹|吸|按吸)$/)).toHaveCount(0)
  await expect(page.getByRole('group', { name: '相对调号' })).toHaveCount(0)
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
  await sample
  await expect(page.locator('.sight-reading-audio-status')).toHaveCount(0)
  await diagram.locator(`button[data-degree="${firstAnswer.degree}"]:not([data-midi="${firstAnswer.midi}"])`).first().tap()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'practiceAudio').peak)).toBeGreaterThan(0.015)
  await expect(page.getByRole('status').filter({ hasText: '八度不对，再试一次' })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', firstNote!)
  await expect(paper.locator('.sight-reading-retry')).toHaveCount(1)
  for (const [index, answer] of round.answers.entries()) {
    await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', attacks[index]!)
    if (index === 1) await page.keyboard.press(String(answer.degree % 7 + 1))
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
  await expect(key).toHaveText('D♭')
  await expect(range).toHaveValue('1')
  await expect(tone).toHaveValue('flute')
  await expect(rhythms).toHaveText(/已选 6 项/)
  await expectFits(page, start)
  await labelMode.selectOption('fixed')
  await start.click()
  await expect(page.getByText('D♭ 调 · 固定调')).toBeVisible()
  await expect(diagram.getByRole('button', { name: /^4孔吹·松键，音名 C5/ })).toBeEnabled()
  await expect(diagram.getByRole('button', { name: /唱名/ })).toHaveCount(0)
  const fixedRound = generateSightReadingRound(settings, () => .05)
  const firstLetter = sightReadingAnswerLabel(fixedRound.answers[0]!, 'fixed')[0]!
  await page.keyboard.press(firstLetter.toLowerCase())
  await expect(page.getByRole('status').filter({ hasText: '第 2 音' })).toBeVisible()
  await expectFits(page, diagram)

  await page.getByRole('button', { name: '调整设置' }).click()
  await key.click()
  await keyDialog.getByRole('button', { name: 'C大调', exact: true }).click()
  await range.selectOption('5')
  await start.click()
  await expect(page.getByText('C 调 · 固定调 · 5–8 孔')).toBeVisible()
  await expect(holeNumbers).toHaveText('5678')
  await expect(diagram.getByRole('button', { name: /^5孔吹·松键，音名 C5/ })).toBeEnabled()
  await expectFits(page, diagram)
})

test('offers rhythm choices without native modal support', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 256 })
  await page.addInitScript(() => Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal'))
  await page.goto('/tools/sight-reading')
  const trigger = page.getByRole('button', { name: /^复杂节奏/ })
  const dialog = page.getByRole('dialog', { name: '复杂节奏' })
  await trigger.click()
  await expectFits(page, dialog)
  await expect(dialog.getByLabel('八分音符')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: '确认' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByLabel('八分音符')).toBeFocused()
  await dialog.getByLabel('三连音').check()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(dialog.getByLabel('三连音')).not.toBeChecked()
  await dialog.getByLabel('三连音').check()
  await dialog.getByRole('button', { name: '确认' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toHaveText(/已选 1 项/)
  await page.getByRole('button', { name: '开始练习' }).click()
  await expect(page.locator('g.tupletNum').first()).toHaveText('3')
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
