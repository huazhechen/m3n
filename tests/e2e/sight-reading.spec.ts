import { expect, test } from './fixtures'
import { compileScorePerformance, parseM3NDocument, scoreEventIds } from '@m3n/notation'
import { createSightReadingStream, DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound, sightReadingButtonPitches, SIGHT_READING_RHYTHMS } from '../../src/lib/sight-reading'
import { sightReadingAnswerLabel } from '../../src/lib/sight-reading-labels'
import type { Locator, Page } from '@playwright/test'

test.describe.configure({ mode: 'parallel' })
test.use({ hasTouch: true, isMobile: true })

test('uses the selected range with the unified keyboard and shows results on one screen', async ({ page }) => {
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
  await expectSettingsLayout(page, start)
  const fields = page.locator('.sight-reading-field')
  expect(await fields.locator(':scope > span:first-child').allTextContents()).toEqual(['调式', '音域', '节奏', '无限模式', '按键显示', '麦克风', '按键发声', '音级颜色'])
  const range = page.getByRole('combobox', { name: '音域', exact: true })
  await expect(range).toHaveValue('4')
  expect(await range.locator('option').allTextContents()).toEqual(['C4–C5', 'C4–D5', 'C4–F5', 'C4–A5', 'C4–C6'])
  const labelMode = page.getByLabel('按键显示')
  await expect(labelMode).toHaveValue('degree')
  const key = page.getByRole('button', { name: /^调式，当前/ })
  const keyDialog = page.getByRole('dialog', { name: '选择调性' })
  await expect(key).toHaveText('C')
  await key.click()
  await expect(keyDialog.getByRole('group', { name: '五度圈，外圈大调，内圈小调' }).getByRole('button')).toHaveCount(24)
  await expect(keyDialog.getByRole('button', { name: 'C大调', exact: true })).toBeFocused()
  await keyDialog.getByRole('button', { name: 'B♭m小调', exact: true }).click()
  await expect(keyDialog).toHaveCount(0)
  await expect(key).toHaveText('D♭')
  await expect(range.locator('option').first()).toHaveText('C4–D♭5')
  await expect(range.locator('option').last()).toHaveText('C4–D♭6')
  await range.selectOption('8')
  const tone = page.getByLabel('按键发声')
  await expect(tone).toHaveAttribute('aria-checked', 'true')
  const rhythms = page.getByLabel('节奏')
  await expect(rhythms).toHaveValue('1')
  expect(await rhythms.locator('option').allTextContents()).toEqual(['无', '基础', '进阶', '高级'])
  await expect(page.getByRole('slider', { name: '速度' })).toHaveValue('0')
  await page.setViewportSize({ width: 568, height: 256 })
  await expectSettingsLayout(page, start)
  await rhythms.selectOption('3')
  await page.setViewportSize({ width: 320, height: 480 })
  await expect(page.getByLabel('临时升降号')).toHaveCount(0)
  await start.click()

  const paper = page.getByRole('img', { name: '八小节练习谱' })
  const settings = {
    ...DEFAULT_SIGHT_READING_SETTINGS, key: 'Db', lastHole: 8, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value),
  } as const
  const round = generateSightReadingRound(settings, () => .5)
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
  await expect(page.getByText('D♭ 调 · 1 = D♭ · C4–D♭6')).toBeVisible()
  const diagram = page.getByRole('group', { name: '顺序按键' })
  const answerButton = (value: number) => diagram.getByRole('button', { name: String(value), exact: true })
  await expect(diagram.getByRole('button')).toHaveCount(7)
  await expect(paper.locator('.sight-reading-current')).toHaveCount(1)
  await expect(paper.locator('.sight-reading-time-cursor')).toHaveCount(0)
  await expect(paper.locator('.sight-reading-current .notehead text')).toHaveCSS('fill', 'rgb(19, 95, 191)')
  await expectFits(page, answerButton(7))
  expect((await staff.boundingBox())!.width).toBeLessThanOrEqual((await paper.locator('..').boundingBox())!.width)
  const logicalWidth = await staff.getAttribute('width')
  expect(logicalWidth).toBe('400')
  await page.setViewportSize({ width: 320, height: 420 })
  await expectFits(page, answerButton(7))
  await expect(paper.locator('g.system')).toHaveCount(4)
  await expect(staff).toHaveAttribute('width', logicalWidth!)
  await expectStaffFit(staff)

  const firstNote = await paper.locator('.sight-reading-current').getAttribute('id')
  await expect(paper.locator('.sight-reading-current .sight-reading-current-ring')).toHaveCount(1)
  const firstAnswer = round.answers[0]!
  await expect(page.locator('.sight-reading-audio-status')).toHaveCount(0)
  await answerButton(firstAnswer.degree % 7 + 1).tap()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'practiceAudio').peak)).toBeGreaterThan(0.015)
  await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', firstNote!)
  await expect(paper.locator('.sight-reading-current .sight-reading-error-ring')).toHaveCount(1)
  await expect(paper.locator('.sight-reading-current-ring')).toHaveCount(0)
  await answerButton(firstAnswer.degree % 7 + 1).tap()
  await expect(paper.locator('.sight-reading-current .sight-reading-error-ring')).toHaveCount(1)
  await answerButton(firstAnswer.degree).tap()
  await expect(paper.locator('.sight-reading-error-ring')).toHaveCount(0)
  await expect(paper.locator('.sight-reading-current .sight-reading-current-ring')).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: /^第 2 音／/ })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', attacks[1]!)
  await expect(paper.locator(`[id="${firstNote}"] .notehead text`)).toHaveCSS('fill', 'rgb(175, 37, 42)')
  for (const [index, answer] of round.answers.entries()) {
    if (index === 0) continue
    await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', attacks[index]!)
    const degree = index === round.answers.length - 1 ? answer.degree % 7 + 1 : answer.degree
    await page.keyboard.press(String(degree))
    if (degree !== answer.degree) {
      await expect(paper.locator('.sight-reading-current .sight-reading-error-ring')).toHaveCount(1)
      await page.keyboard.press(String(answer.degree))
    }
  }
  const result = page.getByRole('region', { name: '第 1 轮得分' })
  await expect(result).toBeVisible()
  await expect(page.getByRole('button', { name: '返回设置', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '结束练习', exact: true })).toHaveCount(0)
  await expect(result.locator('dd').nth(1)).toHaveText(`${Math.round(200 / round.answers.length)}%`)
  await expect(paper).toBeVisible()
  await expect(diagram).toHaveCount(0)
  const confirm = page.getByRole('button', { name: '下一组', exact: true })
  await expectFits(page, confirm)
  const reviewButtons = page.getByRole('group', { name: '复盘错音' })
  const reviewRing = paper.locator('.sight-reading-review-ring')
  const reviewedNote = paper.locator('g.note[id]:has(> .notehead > .sight-reading-review-ring)')
  await expect(reviewRing).toBeInViewport({ ratio: 1 })
  await expect(reviewRing).toHaveCSS('stroke', 'rgb(19, 95, 191)')
  await expect(reviewedNote).toHaveAttribute('id', firstNote!)
  const buttonsBefore = (await reviewButtons.boundingBox())!
  const reviewRow = (await reviewButtons.locator('..').boundingBox())!
  expect(buttonsBefore.x + buttonsBefore.width).toBeCloseTo(reviewRow.x + reviewRow.width, 2)
  await page.getByRole('button', { name: '下一处' }).tap()
  await expect(page.getByRole('status')).toContainText(`错音 2/2 · 第 ${round.answers.length} 音`)
  expect(await reviewButtons.boundingBox()).toEqual(buttonsBefore)
  await expect(reviewedNote).toHaveAttribute('id', attacks.at(-1)!)
  await expect(reviewedNote.locator('.notehead text')).toHaveCSS('fill', 'rgb(175, 37, 42)')
  await expect(reviewRing).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: '上一处' }).tap()
  await expect(reviewedNote).toHaveAttribute('id', firstNote!)
  await page.setViewportSize({ width: 1600, height: 900 })
  await expectStaffFit(staff)
  await expect(staff).toHaveAttribute('width', logicalWidth!)
  await page.setViewportSize({ width: 640, height: 320 })
  await expectFits(page, confirm)
  await page.clock.fastForward(60_000)
  await expect(page.getByRole('heading', { name: '第 1 轮', exact: true })).toBeVisible()
  await page.evaluate(() => { Math.random = () => .05 })
  await confirm.tap()
  await expect(page.getByRole('button', { name: '结束练习', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '返回设置', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '第 2 轮', exact: true })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveCount(1)
  await expectFits(page, answerButton(7))
  await page.getByRole('button', { name: '结束练习' }).click()
  await expect(key).toHaveText('D♭')
  await expect(range).toHaveValue('8')
  await expect(tone).toHaveAttribute('aria-checked', 'true')
  await expect(rhythms).toHaveValue('3')
  await expectSettingsLayout(page, start)
  await labelMode.selectOption('pitch')
  await start.click()
  await expect(page.getByText('D♭ 调 · 固定调')).toBeVisible()
  await expect(diagram.getByRole('button', { name: 'C', exact: true })).toBeEnabled()
  await expect(diagram.getByRole('button', { name: /音级/ })).toHaveCount(0)
  const fixedRound = generateSightReadingRound(settings, () => .05)
  const firstLetter = sightReadingAnswerLabel(fixedRound.answers[0]!, 'pitch')[0]!
  await page.keyboard.press(firstLetter.toLowerCase())
  await expect(page.getByRole('status').filter({ hasText: '第 2 音' })).toBeVisible()
  await expectFits(page, diagram)

  await page.getByRole('button', { name: '结束练习' }).click()
  await key.click()
  await keyDialog.getByRole('button', { name: 'C大调', exact: true }).click()
  await range.selectOption('4')
  await start.click()
  await expect(page.getByText('C 调 · 固定调 · C4–C5')).toBeVisible()
  await expect(diagram.getByRole('button', { name: 'C', exact: true })).toBeEnabled()
  await expectFits(page, diagram)
})

test('uses the playback traffic light before timed reading and grades at each deadline', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 })
  await page.addInitScript(() => {
    Math.random = () => .5
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  const tempo = page.getByRole('slider', { name: '速度' })
  await expect(tempo).toHaveAttribute('min', '0')
  await expect(tempo).toHaveAttribute('max', '120')
  await expect(tempo).toHaveAttribute('step', '10')
  await tempo.fill('60')
  await page.getByLabel('节奏').selectOption('3')

  const round = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value), tempo: 60 }, () => .5)
  const performance = compileScorePerformance(parseM3NDocument(round.source))
  const time = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(time + 1_000)
  await page.getByRole('button', { name: '开始练习' }).click({ force: true })
  const staff = page.locator('svg[data-notation="staff"]')
  const band = staff.locator('.sight-reading-note-band')
  const cursor = staff.locator('.sight-reading-time-cursor')
  const progress = page.locator('.sight-reading-progress [role="status"]')
  const firstAnswer = page.getByRole('group', { name: '顺序按键' }).getByRole('button').nth(round.answers[0]!.degree - 1)
  await expect(band).toHaveCount(1)
  await expect(cursor).toHaveCount(1)
  await expect(progress).toHaveText('开始跟拍后有三拍预备')
  await expect(firstAnswer).toBeDisabled()
  await expectFits(page, page.getByRole('group', { name: '顺序按键' }))
  const geometry = () => band.evaluate(rect => {
    const measure = rect.parentElement!
    const line = measure.querySelector('.sight-reading-time-cursor')!
    const active = measure.querySelector<SVGGraphicsElement>('.sight-reading-current .notehead text')!.getBBox()
    const transform = (rect as SVGGraphicsElement).getCTM()!.inverse().multiply(measure.querySelector<SVGGraphicsElement>('.sight-reading-current .notehead text')!.getCTM()!)
    const left = Number(rect.getAttribute('x'))
    const right = left + Number(rect.getAttribute('width'))
    return { left, right, x: Number(line.getAttribute('x1')), noteLeft: transform.a * active.x + transform.e, noteRight: transform.a * (active.x + active.width) + transform.e, measure: measure.id }
  })
  const first = await geometry()
  const writtenNotes = staff.locator('g.note[id]')
  const firstHead = writtenNotes.nth(0).locator('.notehead text')
  const nextHead = writtenNotes.nth(1).locator('.notehead text')
  const thirdHead = writtenNotes.nth(2).locator('.notehead text')
  await expect(firstHead).toHaveCSS('fill', 'rgb(19, 95, 191)')
  await expect(nextHead).toHaveCSS('fill', 'rgb(0, 0, 0)')
  expect(first.left).toBeCloseTo(first.noteLeft, 3)
  expect(first.right).toBeGreaterThan(first.noteRight)
  expect(first.x).toBe(first.left)
  await staff.locator('g.note[id]').first().click({ force: true })
  await page.clock.fastForward(60_000)
  await expect(progress).toHaveText('开始跟拍后有三拍预备')
  expect((await geometry()).x).toBe(first.left)
  const begin = async () => {
    const light = staff.locator('.startup-beat-highlight')
    await page.getByRole('button', { name: '开始跟拍' }).click({ force: true })
    await expect(light).toHaveCSS('fill', 'rgb(239, 83, 80)')
    await page.clock.runFor(1_000)
    await expect(light).toHaveCSS('fill', 'rgb(253, 216, 53)')
    await page.clock.runFor(1_000)
    await expect(light).toHaveCSS('fill', 'rgb(102, 187, 106)')
    await expect(firstAnswer).toBeDisabled()
    await page.clock.runFor(1_000)
    await expect(light).toHaveCount(0)
    await expect(firstAnswer).toBeEnabled()
  }
  await begin()
  await firstAnswer.tap({ force: true })
  await expect(progress).toHaveText(/^第 1 音／.*已答对$/)
  await expect(firstHead).toHaveCSS('fill', 'rgb(25, 113, 59)')
  expect((await geometry()).x).toBe(first.left)
  await page.clock.fastForward(250)
  expect((await geometry()).x).toBeCloseTo(first.left + (first.right - first.left) / 4, 3)
  const answer = (index: number) => page.keyboard.press(String(round.answers[index]!.degree))
  await page.clock.fastForward(250)
  expect((await geometry()).x).toBeCloseTo((first.left + first.right) / 2, 3)
  await page.clock.fastForward(249)
  await answer(1)
  await expect(nextHead).toHaveCSS('fill', 'rgb(0, 0, 0)')
  await page.clock.fastForward(1)
  await answer(1)
  await expect(nextHead).toHaveCSS('fill', 'rgb(25, 113, 59)')
  await expect(progress).toHaveText(/^第 1 音／.*已答对$/)
  expect((await geometry()).x).toBeCloseTo(first.left + (first.right - first.left) * .75, 3)
  await page.clock.fastForward(250)
  await expect(progress).toHaveText(/^第 2 音／.*已答对$/)
  expect((await geometry()).left).toBeCloseTo(first.right, 3)
  const thirdTime = (performance.notes[2]!.start + .05) * 1_000
  await page.clock.fastForward(thirdTime - 1_000)
  await expect(progress).toHaveText(/^第 3 音／/)
  await expect(thirdHead).toHaveCSS('fill', 'rgb(19, 95, 191)')
  const fourthTime = (performance.notes[3]!.start + .05) * 1_000
  await page.clock.fastForward(fourthTime - thirdTime)
  await expect(progress).toHaveText(/^第 4 音／/)
  await expect(thirdHead).toHaveCSS('fill', 'rgb(175, 37, 42)')

  const tied = performance.notes.findIndex(note => note.start * 1_000 > fourthTime
    && performance.elements.filter(element => element.start >= note.start && element.start < note.end).length > 1)
  expect(tied).toBeGreaterThan(0)
  const tiedDuration = performance.notes[tied]!.end - performance.notes[tied]!.start
  const tiedTime = (performance.notes[tied]!.start + tiedDuration * .85) * 1_000
  await page.clock.fastForward(tiedTime - fourthTime)
  await expect(progress).toHaveText(new RegExp('^第 ' + (tied + 1) + ' 音／'))
  const tiedGeometry = await geometry()
  expect((tiedGeometry.x - tiedGeometry.left) / (tiedGeometry.right - tiedGeometry.left)).toBeCloseTo(.85, 3)
  const correctNotes = staff.locator('g.note[id][data-note-feedback="correct"]')
  const correctBeforeTie = await correctNotes.count()
  await page.setViewportSize({ width: 568, height: 256 })
  expect(await geometry()).toMatchObject({ left: tiedGeometry.left, right: tiedGeometry.right, x: tiedGeometry.x, measure: tiedGeometry.measure })
  await answer(tied)
  await expect(progress).toHaveText(/已答对$/)
  await expect(correctNotes).toHaveCount(correctBeforeTie + 2)
  await page.clock.fastForward(tiedDuration * 150)
  await expect(progress).toHaveText(new RegExp('^第 ' + (tied + 2) + ' 音／'))
  await expectStaffFit(staff)

  await page.clock.fastForward(60_000)
  const result = page.getByRole('region', { name: '第 1 轮得分' })
  await expect(result).toBeVisible()
  await expect(page.getByRole('button', { name: '返回设置', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '结束练习', exact: true })).toHaveCount(0)
  await expect(result.getByRole('status')).toHaveText(new RegExp('错音 1/' + (round.answers.length - 3) + ' · 第 3 音'))
  await expect(result.locator('dd').nth(1)).toHaveText(`${Math.round((round.answers.length - 3) / round.answers.length * 100)}%`)
  await expect(cursor).toHaveCount(0)
  await expect(band).toHaveCount(0)
  const next = result.getByRole('button', { name: '下一组' })
  await expectFits(page, next)
  await next.click({ force: true })
  await expect(page.getByRole('heading', { name: '第 2 轮', exact: true })).toBeVisible()
  await expect(progress).toHaveText('开始跟拍后有三拍预备')
  await expect(firstAnswer).toBeDisabled()
  await expect(cursor).toHaveCount(1)
  await begin()
  await page.keyboard.press(String(round.answers[0]!.degree % 7 + 1))
  await expect(progress).toHaveText(/^第 1 音 · .*不对，再试一次$/)
  await expect(firstHead).toHaveCSS('fill', 'rgb(175, 37, 42)')
  await page.clock.fastForward(250)
  await answer(0)
  await expect(progress).toHaveText(/^第 1 音／.*已答对$/)
  await expect(firstHead).toHaveCSS('fill', 'rgb(25, 113, 59)')
  await page.getByRole('button', { name: '结束练习' }).click({ force: true })
  await page.clock.fastForward(60_000)
  await expect(tempo).toHaveValue('60')
  await expect(staff).toHaveCount(0)
})

test('keeps the score position and scale fixed when timed practice starts', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => .5
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  for (const continuous of [false, true]) {
    for (const size of [{ width: 390, height: 844 }, { width: 568, height: 256 }]) {
      await page.setViewportSize(size)
      await page.getByRole('slider', { name: '速度' }).fill('60')
      const infinite = page.getByRole('switch', { name: '无限模式' })
      if (await infinite.getAttribute('aria-checked') !== String(continuous)) await infinite.click()
      await page.getByRole('button', { name: '开始练习' }).click()
      const card = page.locator('.sight-reading-paper')
      const firstNote = card.locator('g.note[id] .notehead').first()
      await expect(firstNote).toBeVisible()
      const start = page.getByRole('button', { name: '开始跟拍' })
      await expect(start).toBeEnabled()
      const before = { card: await card.boundingBox(), note: await firstNote.boundingBox() }
      await start.click()
      await page.clock.runFor(3_100)
      await expect(start).toBeHidden()
      const after = { card: await card.boundingBox(), note: await firstNote.boundingBox() }
      expect(after).toEqual(before)
      await page.getByRole('button', { name: '结束练习' }).click()
    }
  }
})

test('restores the complete sight-reading configuration and keeps microphone and infinite mode independent', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 256 })
  await page.goto('/tools/sight-reading')
  await page.getByRole('button', { name: /^调式，/ }).click()
  await page.getByRole('button', { name: 'G大调', exact: true }).click()
  await page.getByLabel('按键显示').selectOption('fixed-solfege')
  await page.getByLabel('音域').selectOption('7')
  const tempo = page.getByRole('slider', { name: '速度' })
  const slower = page.getByRole('button', { name: '减慢速度' })
  const faster = page.getByRole('button', { name: '加快速度' })
  await expect(tempo).toHaveAttribute('aria-valuetext', '自由')
  await expect(slower).toBeDisabled()
  await faster.click()
  await expect(tempo).toHaveValue('10')
  await slower.click()
  await expect(tempo).toHaveValue('0')
  await tempo.press('End')
  await expect(tempo).toHaveValue('120')
  await expect(faster).toBeDisabled()
  await tempo.press('ArrowLeft')
  await expect(tempo).toHaveValue('110')
  await tempo.fill('90')
  await page.getByRole('switch', { name: '按键发声' }).click()
  await page.getByLabel('节奏').selectOption('2')
  const microphone = page.getByRole('switch', { name: '麦克风' })
  const continuous = page.getByRole('switch', { name: '无限模式' })
  const colors = page.getByRole('switch', { name: '音级颜色' })
  await expect(colors).toHaveAttribute('aria-checked', 'false')
  await colors.click()
  await microphone.click()
  await expect(continuous).toHaveAttribute('aria-checked', 'false')
  await continuous.click()
  await page.reload()
  await expect(page.getByRole('button', { name: /^调式，/ })).toHaveText('G')
  await expect(page.getByLabel('按键显示')).toHaveValue('fixed-solfege')
  await expect(page.getByLabel('音域')).toHaveValue('7')
  await expect(tempo).toHaveValue('90')
  await expect(colors).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: '按键发声' })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: '口琴布局' })).toHaveCount(0)
  await expect(page.getByLabel('节奏')).toHaveValue('2')
  await expect(microphone).toHaveAttribute('aria-checked', 'true')
  await expect(continuous).toHaveAttribute('aria-checked', 'true')
  await expectFits(page, page.getByRole('button', { name: '开始练习' }))
})

test('reports infinite score rendering failures and retries with microphone enabled', async ({ page }) => {
  await page.addInitScript(() => {
    const consolidate = SVGTransformList.prototype.consolidate
    let failed = false
    SVGTransformList.prototype.consolidate = function () {
      if (!failed) {
        failed = true
        throw new Error('Synthetic SVG transform failure')
      }
      return consolidate.call(this)
    }
  })
  await page.goto('/tools/sight-reading')
  await page.getByRole('switch', { name: '无限模式' }).click()
  await page.getByRole('switch', { name: '麦克风' }).click()
  await page.getByRole('button', { name: '开始练习' }).click()
  await expect(page.getByRole('alert')).toContainText('Synthetic SVG transform failure')
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.locator('.sight-reading-score svg')).toHaveCount(5)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('正在绘制谱面…')).toHaveCount(0)
})

test('uses the unified layout with independent degree, letter and solfege display', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.addInitScript(() => { Math.random = () => .5 })
  await page.goto('/tools/sight-reading')
  const start = page.getByRole('button', { name: '开始练习' })
  await expectFits(page, start)
  await start.click()
  const degrees = page.getByRole('group', { name: '顺序按键' })
  const buttons = degrees.getByRole('button')
  expect(await buttons.allTextContents()).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  await expect(degrees.locator('.sight-reading-octave')).toHaveCount(0)
  for (const size of [{ width: 320, height: 480 }, { width: 390, height: 844 }, { width: 568, height: 256 }]) {
    await page.setViewportSize(size)
    await expectFits(page, degrees)
    const positions = await buttons.evaluateAll(elements => elements.map(element => {
      const bounds = element.getBoundingClientRect()
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, hit: hit?.closest('button') === element }
    }))
    expect(positions.every(position => position.hit)).toBe(true)
    const gap = await degrees.evaluate(group => {
      const buttons = group.querySelectorAll('button')
      const first = buttons[0]!.getBoundingClientRect()
      const second = buttons[1]!.getBoundingClientRect()
      const hit = document.elementFromPoint((first.right + second.left) / 2, first.top + first.height / 2)
      return { width: second.left - first.right, button: Boolean(hit?.closest('button')) }
    })
    expect(gap.width).toBeGreaterThanOrEqual(3)
    expect(gap.button).toBe(false)
    for (let i = 0; i < 7; i++) expect(positions[i]!.y).toBeCloseTo(positions[i < 3 ? 0 : 3]!.y, 1)
    expect(positions[3]!.x - positions[2]!.x).toBeCloseTo((positions[1]!.x - positions[0]!.x) / 2, 1)
    expect(positions[3]!.y - positions[0]!.y).toBeCloseTo((positions[0]!.height + 4) * .75, 1)
  }
  await page.setViewportSize({ width: 320, height: 480 })
  const round = generateSightReadingRound(DEFAULT_SIGHT_READING_SETTINGS, () => .5)
  const staff = page.locator('svg[data-notation="staff"]')
  const attacks = staff.locator('g.note[id]')
  const wrong = round.answers[0]!.degree % 7
  await buttons.nth(wrong).click()
  await expect(buttons.nth(wrong)).toHaveAttribute('data-feedback', 'incorrect')
  await expect(attacks.first().locator('.sight-reading-error-ring')).toHaveCount(1)
  const correct = round.answers[0]!.degree - 1
  await page.keyboard.press(String(correct + 1))
  await expect(buttons.nth(correct)).toHaveAttribute('data-feedback', 'correct')
  await expect(attacks.first().locator('.sight-reading-error-ring')).toHaveCount(0)
  await expect(buttons.nth(correct)).not.toHaveAttribute('data-feedback', /.+/, { timeout: 2_000 })
  await page.getByRole('button', { name: '结束练习' }).click()
  await start.click()
  const upper = round.answers.findIndex(answer => answer.degree === 1 && answer.midi === 72)
  expect(upper).toBeGreaterThanOrEqual(0)
  for (const answer of round.answers.slice(0, upper)) {
    const choice = sightReadingButtonPitches(DEFAULT_SIGHT_READING_SETTINGS, answer, false).indexOf(answer.midi)
    await buttons.nth(choice).click()
  }
  await expect(buttons.first()).toBeEnabled()
  // Freeze the 400ms feedback timer while inspecting the transient state.
  await page.clock.install()
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 50)
  await page.keyboard.press('8')
  await expect(buttons.first()).toHaveAttribute('data-feedback', 'correct')
  await expect(attacks.nth(upper)).toHaveAttribute('data-note-feedback', 'correct')
  await page.clock.resume()
  await page.getByRole('button', { name: '结束练习' }).click()
  await page.getByLabel('按键显示').selectOption('pitch')
  await start.click()
  const letters = page.getByRole('group', { name: '顺序按键' })
  expect(await letters.getByRole('button').allTextContents()).toEqual(['C', 'D', 'E', 'F', 'G', 'A', 'B'])
  await expectFits(page, letters)
  await page.getByRole('button', { name: '结束练习' }).click()
  const display = page.getByLabel('按键显示')
  expect(await display.locator('option').allTextContents()).toEqual(['音级（123）', '音名（CDE）', '首调唱名（do re mi）', '固定调唱名（do re mi）'])
  await display.selectOption('movable-solfege')
  await start.click()
  expect(await letters.getByRole('button').allTextContents()).toEqual(['do', 're', 'mi', 'fa', 'sol', 'la', 'si'])
  await page.getByRole('button', { name: '结束练习' }).click()
  await display.selectOption('fixed-solfege')
  await start.click()
  expect(await letters.getByRole('button').allTextContents()).toEqual(['do', 're', 'mi', 'fa', 'sol', 'la', 'si'])
  await page.getByRole('button', { name: '结束练习' }).click()
  await expect(display).toHaveValue('fixed-solfege')
  await page.getByRole('button', { name: /^调式，/ }).click()
  await page.getByRole('button', { name: 'G大调', exact: true }).click()
  await start.click()
  await expect(page.getByRole('group', { name: '顺序按键' }).getByRole('button')).toHaveText(['do', 're', 'mi', 'fa', 'sol', 'la', 'si'])
})

test('shows timed sequential button feedback for judged answers', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => .5
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await page.getByRole('slider', { name: '速度' }).fill('60')
  await page.getByRole('button', { name: '开始练习' }).click()
  const start = page.getByRole('button', { name: '开始跟拍' })
  await expect(start).toBeEnabled()
  await start.click()
  await page.clock.runFor(3_000)
  await expect(page.locator('.sight-reading-current .sight-reading-current-ring')).toHaveCount(1)
  const buttons = page.getByRole('group', { name: '顺序按键' }).getByRole('button')
  const round = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, tempo: 60 }, () => .5)
  const correct = round.answers[0]!.degree - 1
  const wrong = (correct + 1) % 7
  await buttons.nth(wrong).click()
  await expect(buttons.nth(wrong)).toHaveAttribute('data-feedback', 'incorrect')
  await expect(page.locator('.sight-reading-error-ring')).toHaveCount(0)
  await buttons.nth(correct).click()
  await expect(buttons.nth(correct)).toHaveAttribute('data-feedback', 'correct')
  await expect(page.locator('.sight-reading-current-ring')).toHaveCount(0)
  await page.clock.runFor(400)
  await expect(buttons.nth(correct)).not.toHaveAttribute('data-feedback', /.+/)
  await page.clock.runFor(600)
  await expect(page.locator('.sight-reading-current .sight-reading-current-ring')).toHaveCount(1)
})

test('rolls continuously, retains surviving SVGs in place and discards old rows', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 256 })
  await page.addInitScript(() => { Math.random = () => .5 })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  const rhythms = SIGHT_READING_RHYTHMS.map(option => option.value)
  await page.getByRole('button', { name: /^调式，/ }).click()
  await page.getByRole('button', { name: 'D♭大调', exact: true }).click()
  await page.getByLabel('音域').selectOption('8')
  await page.getByLabel('节奏').selectOption('3')
  await page.getByRole('switch', { name: '无限模式' }).click()
  await page.getByRole('button', { name: '开始练习' }).click()
  const progress = page.locator('.sight-reading-progress [role="status"]')
  const track = page.locator('.sight-reading-track')
  const rows = track.locator(':scope > svg')
  const next = createSightReadingStream({ ...DEFAULT_SIGHT_READING_SETTINGS, key: 'Db', lastHole: 8, rhythms }, () => .5)
  const answers = Array.from({ length: 4 }, () => next().answers).flat()
  await expect(rows).toHaveCount(5)
  const meters = track.locator('[data-m3n-glyph="time4"]')
  await expect(meters).toHaveCount(2)
  await expect(rows.first().locator('[data-m3n-glyph="time4"]')).toHaveCount(2)
  const card = page.locator('.sight-reading-paper')
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }, { width: 568, height: 256 }]) {
    await page.setViewportSize(size)
    await expect.poll(async () => {
      const box = (await card.boundingBox())!
      return Math.abs((box.width - 2) / (box.height - 2) - 400 / 352)
    }).toBeLessThan(.002)
    await expect.poll(() => track.evaluate(element => {
      const box = element.closest('.sight-reading-paper')!.getBoundingClientRect()
      const expected = (box.width - 2) * 88 / 400
      return Math.max(...[...element.children].map(row => Math.abs(row.getBoundingClientRect().height - expected)))
    })).toBeLessThan(.05)
    await expectFits(page, card)
  }
  const cardBounds = (await card.boundingBox())!
  const getScales = () => rows.evaluateAll(elements => elements.map(element => {
    const svg = element as SVGSVGElement
    const viewBox = svg.viewBox.baseVal
    const screen = svg.getScreenCTM()!
    const bounds = svg.getBoundingClientRect()
    const system = svg.querySelector<SVGGElement>('g.system')!
    const [inkX, inkY, inkWidth, inkHeight] = system.dataset.m3nInkBounds!.split(' ').map(Number) as [number, number, number, number]
    const transform = system.getScreenCTM()!
    return { width: viewBox.width, height: viewBox.height, x: screen.a, y: screen.d, fittedWidth: viewBox.width * screen.a, availableWidth: bounds.width,
      inkLeft: inkX * transform.a + transform.e, inkRight: (inkX + inkWidth) * transform.a + transform.e,
      inkTop: inkY * transform.d + transform.f, inkBottom: (inkY + inkHeight) * transform.d + transform.f,
      left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom }
  }))
  const initial = (await getScales())[0]!
  expect(initial.fittedWidth).toBeCloseTo(initial.availableWidth, 1)
  const expectSameScale = async () => {
    for (const row of await getScales()) {
      expect(row.width).toBe(initial.width)
      expect(row.height).toBe(initial.height)
      expect(row.x).toBeCloseTo(initial.x, 6)
      expect(row.y).toBeCloseTo(initial.y, 6)
      expect(row.inkLeft).toBeGreaterThanOrEqual(row.left - .1)
      expect(row.inkRight).toBeLessThanOrEqual(row.right + .1)
      expect(row.inkTop).toBeGreaterThanOrEqual(row.top - .1)
      expect(row.inkBottom).toBeLessThanOrEqual(row.bottom + .1)
    }
  }
  await expectSameScale()
  const second = (await rows.nth(1).elementHandle())!
  const top = (await rows.first().boundingBox())!.y
  let index = 0
  await expect(progress).toHaveText('第 1 音')
  await page.keyboard.press(String(answers[0]!.degree % 7 + 1))
  await expect(progress).toContainText('再试一次')
  await expect(rows.first().locator('.sight-reading-current .sight-reading-error-ring')).toHaveCount(1)

  for (let row = 0; row < 10; row++) {
    await expect(rows).toHaveCount(5)
    const end = Number(await rows.nth(1).getAttribute('data-sight-reading-row'))
    const previous = await rows.first().getAttribute('data-sight-reading-row')
    while (index < end) await page.keyboard.press(String(answers[index++]!.degree))
    await expect(progress).toHaveText(`第 ${end + 1} 音`)
    if (row === 0) {
      await page.clock.runFor(800)
      expect((await second.boundingBox())!.y).toBeGreaterThan(top)
      expect(await track.evaluate(element => element.style.transform)).toContain('translate3d')
      await expectSameScale()
      await page.clock.runFor(980)
      const before = (await second.boundingBox())!.y
      await page.clock.runFor(45)
      expect(Math.abs((await second.boundingBox())!.y - before)).toBeLessThan(1)
      expect(await second.evaluate(element => element === element.parentElement?.firstElementChild)).toBe(true)
    } else await page.clock.runFor(1850)
    await expect(rows.first()).toHaveAttribute('data-sight-reading-row', String(end))
    await expect(track.locator(`[data-sight-reading-row="${previous}"]`)).toHaveCount(0)
    await expectSameScale()
    await expect(meters).toHaveCount(0)
    expect(await card.boundingBox()).toEqual(cardBounds)
  }
  await expect(page.getByRole('heading', { name: '无限练习' })).toBeVisible()
  await page.getByRole('button', { name: '结束练习' }).click()
  await expect(rows).toHaveCount(0)
})

// Each mode needs a fresh history. Deliberate mistakes change the next round's pitch weights.
for (const continuous of [false, true]) {
  test(`keeps error rings clear of neighbouring notes in dense ${continuous ? 'infinite' : 'ordinary'} scores`, async ({ page }) => {
    await page.addInitScript(() => { Math.random = () => .5 })
    await page.goto('/tools/sight-reading')
    await page.getByLabel('节奏').selectOption('3')
    const toggle = page.getByRole('switch', { name: '无限模式' })
    if (await toggle.getAttribute('aria-checked') !== String(continuous)) await toggle.click()
    await page.getByRole('button', { name: '开始练习' }).click()
    const buttons = page.getByRole('group', { name: '顺序按键' }).getByRole('button')
    await expect(buttons.first()).toBeEnabled()
    const settings = { ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value) }
    const round = continuous ? createSightReadingStream(settings, () => .5)() : generateSightReadingRound(settings, () => .5)
    for (const answer of round.answers.slice(0, 16)) {
      await expect(page.locator('.sight-reading-current .sight-reading-current-ring')).toHaveCount(1)
      await buttons.nth(answer.degree % 7).click()
      const ring = page.locator('.sight-reading-error-ring')
      await expect(ring).toHaveCount(1)
      const clearance = await ring.evaluate(element => {
        const head = element.parentElement as unknown as SVGGElement
        const heads = [...head.closest('g.system')!.querySelectorAll<SVGGElement>('g.note[id] > .notehead')]
        const index = heads.indexOf(head)
        const circle = element as SVGGraphicsElement
        const box = circle.getBBox()
        const matrix = circle.getCTM()!
        const left = matrix.a * (box.x - 1) + matrix.e
        const right = matrix.a * (box.x + box.width + 1) + matrix.e
        return [heads[index - 1], heads[index + 1]].map((neighbour, direction) => {
          if (!neighbour) return Infinity
          const bounds = neighbour.getBBox()
          const transform = neighbour.getCTM()!
          const neighbourLeft = transform.a * bounds.x + transform.e
          const neighbourRight = transform.a * (bounds.x + bounds.width) + transform.e
          return direction === 0 ? left - neighbourRight : neighbourLeft - right
        })
      })
      expect(Math.min(...clearance)).toBeGreaterThanOrEqual(0)
      await buttons.nth(answer.degree - 1).click()
      await expect(ring).toHaveCount(0)
    }
    await page.getByRole('button', { name: '结束练习' }).click()
  })
}

test('keeps timed infinite reading on the beat while replacing completed rows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    Math.random = () => .5
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await page.getByRole('slider', { name: '速度' }).fill('60')
  await page.getByRole('switch', { name: '无限模式' }).click()
  const start = page.getByRole('button', { name: '开始练习' })
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 500)
  await start.click({ force: true })
  const rows = page.locator('.sight-reading-track > svg')
  await expect(rows).toHaveCount(5)
  const startPosition = await rows.nth(1).getAttribute('data-sight-reading-row')
  await page.getByRole('button', { name: '开始跟拍' }).click({ force: true })
  const progress = page.locator('.sight-reading-progress [role="status"]')
  await page.clock.runFor(3_000)
  await expect(progress).toHaveText('第 1 音')
  await page.clock.fastForward(8_050)
  await expect(progress).toHaveText(`第 ${Number(startPosition) + 1} 音`)
  await page.clock.runFor(40)
  await expect(rows.first()).toHaveAttribute('data-sight-reading-row', startPosition!)
  const round = createSightReadingStream(DEFAULT_SIGHT_READING_SETTINGS, () => .5)()
  const answer = round.answers[Number(startPosition)]!
  await page.keyboard.press(String(answer.degree))
  await expect(progress).toHaveText(`第 ${Number(startPosition) + 1} 音 · 已答对`)
  await expect(rows.first().locator('.sight-reading-time-cursor')).toHaveCount(1)
  await expect(page.locator('.sight-reading-time-cursor')).toHaveCount(1)
})

test('follows a tied note across an infinite row in timed reading', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    Math.random = () => .5
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'webkitAudioContext')
  })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await page.getByRole('slider', { name: '速度' }).fill('60')
  await page.getByLabel('节奏').selectOption('3')
  await page.getByRole('switch', { name: '无限模式' }).click()
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 500)
  await page.getByRole('button', { name: '开始练习' }).click({ force: true })
  const round = createSightReadingStream({ ...DEFAULT_SIGHT_READING_SETTINGS,
    rhythms: SIGHT_READING_RHYTHMS.map(option => option.value), tempo: 60 }, () => .5)()
  const notes = compileScorePerformance(parseM3NDocument(round.source)).notes
  const index = notes.findIndex(note => note.start < 16 && note.end > 16)
  expect(index).toBeGreaterThan(0)
  const progress = page.locator('.sight-reading-progress [role="status"]')
  const cursor = page.locator('.sight-reading-time-cursor')
  await expect(page.locator('.sight-reading-track > svg')).toHaveCount(5)
  await expect(page.getByRole('button', { name: '开始跟拍' })).toBeEnabled()
  await page.getByRole('button', { name: '开始跟拍' }).click({ force: true })
  await page.clock.runFor(3_000)
  await page.clock.fastForward(15_500)
  await expect(progress).toHaveText(`第 ${index + 1} 音`)
  const firstRow = await cursor.evaluate(element => element.closest('svg')!.getAttribute('data-sight-reading-row'))
  await page.clock.fastForward(1_000)
  await expect(progress).toHaveText(`第 ${index + 1} 音`)
  const nextRow = await cursor.evaluate(element => element.closest('svg')!.getAttribute('data-sight-reading-row'))
  expect(nextRow).not.toBe(firstRow)
  await page.keyboard.press(String(round.answers[index]!.degree))
  await expect(progress).toHaveText(`第 ${index + 1} 音 · 已答对`)
  await page.clock.fastForward(2_600)
  await expect(progress).toHaveText(`第 ${index + 2} 音`)
})

test('keeps score geometry when switching off the microphone on a portrait tablet', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const context = new AudioContext()
      const output = context.createMediaStreamDestination()
      const track = output.stream.getAudioTracks()[0]!
      const stop = track.stop.bind(track)
      track.stop = () => { stop(); void context.close() }
      return output.stream
    } })
  })
  await page.goto('/tools/sight-reading')
  for (const continuous of [false, true]) {
    const infinite = page.getByRole('switch', { name: '无限模式' })
    if (await infinite.getAttribute('aria-checked') !== String(continuous)) await infinite.click()
    const microphone = page.getByRole('switch', { name: '麦克风' })
    if (await microphone.getAttribute('aria-checked') !== 'true') await microphone.click()
    await page.getByRole('button', { name: '开始练习' }).click()
    const card = page.locator('.sight-reading-paper')
    const head = card.locator('g.note[id] .notehead').first()
    await expect(head).toBeVisible()
    await expect(page.getByRole('meter', { name: '麦克风音量' })).toBeVisible()
    const before = { card: await card.boundingBox(), head: await head.boundingBox() }
    await page.getByRole('button', { name: '关闭麦克风' }).click()
    await expect(page.getByRole('group', { name: '顺序按键' })).toBeVisible()
    expect({ card: await card.boundingBox(), head: await head.boundingBox() }).toEqual(before)
    await page.getByRole('button', { name: '结束练习' }).click()
  }
})

for (const byteSampling of [false, true]) test(`accepts quiet microphone attacks and releases the stream (${byteSampling ? 'byte' : 'float'} sampling)`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 })
  await page.addInitScript(byteSampling => {
    Math.random = () => .5
    // Model browsers that only process analysers connected to an output.
    const outputs = new WeakSet<AudioNode>()
    const analyserOutputs = new WeakMap<AnalyserNode, GainNode>()
    const connect = AudioNode.prototype.connect
    Object.defineProperty(AudioNode.prototype, 'connect', { configurable: true, value: function (this: AudioNode, destination: AudioNode, ...args: number[]) {
      const result = Reflect.apply(connect, this, [destination, ...args])
      if (this instanceof GainNode && destination instanceof AudioDestinationNode) outputs.add(this)
      if (this instanceof AnalyserNode && destination instanceof GainNode) analyserOutputs.set(this, destination)
      return result
    } })
    const read = AnalyserNode.prototype.getFloatTimeDomainData
    AnalyserNode.prototype.getFloatTimeDomainData = function (buffer) {
      const output = analyserOutputs.get(this)
      if (!output || !outputs.has(output) || output.gain.value !== 0) { buffer.fill(0); return }
      read.call(this, buffer)
    }
    if (byteSampling) Object.defineProperty(AnalyserNode.prototype, 'getFloatTimeDomainData', { value: undefined })
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'playback' }, configurable: true })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      if (Reflect.get(navigator, 'audioSession').type !== 'auto') throw new Error('Audio session was not reset')
      const context = new AudioContext()
      const oscillator = context.createOscillator()
      const level = context.createGain()
      const output = context.createMediaStreamDestination()
      oscillator.connect(level).connect(output)
      level.gain.value = 0
      oscillator.start()
      await context.resume()
      const track = output.stream.getAudioTracks()[0]!
      const stop = track.stop.bind(track)
      const practiceMic = {
        stopped: false,
        play(midi: number | null) {
          if (midi !== null) oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12)
          level.gain.value = midi === null ? 0 : .03
        },
      }
      track.stop = () => { stop(); practiceMic.stopped = true; void context.close() }
      Object.assign(window, { practiceMic })
      return output.stream
    } })
  }, byteSampling)
  await page.goto('/tools/sight-reading')
  await page.getByRole('switch', { name: '麦克风' }).click()
  await page.getByRole('button', { name: '开始练习' }).click()
  const progress = page.locator('.sight-reading-progress [role="status"]')
  await expect(progress).toHaveText(/^第 1 音／/)
  await expect(page.getByRole('group', { name: '顺序按键' })).toHaveCount(0)
  const meter = page.getByRole('meter', { name: '麦克风音量' })
  await expect(meter).toHaveAttribute('aria-valuetext', /识别门槛 -42 dBFS/)
  await expect(meter).toHaveAttribute('aria-valuenow', '-100')
  await expect(page.locator('.sight-reading-level-label')).toContainText('音量 ≤ -100 dBFS')
  const staff = page.locator('svg[data-notation="staff"]')
  const round = generateSightReadingRound(DEFAULT_SIGHT_READING_SETTINGS, () => .5)
  const play = (midi: number | null) => page.evaluate(value => {
    (window as unknown as { practiceMic: { play: (midi: number | null) => void } }).practiceMic.play(value)
  }, midi)
  await play(round.answers[0]!.midi + 1)
  await expect.poll(async () => Number(await meter.getAttribute('aria-valuenow'))).toBeGreaterThan(-42)
  await expect(page.locator('.sight-reading-level-label')).not.toContainText('音量 ≤ -100 dBFS')
  await expect(progress).toContainText('再试一次')
  await expect(staff.locator('g.note[id]').first()).toHaveAttribute('data-note-feedback', 'incorrect')
  await expect(staff.locator('.sight-reading-current .sight-reading-error-ring')).toHaveCount(1)
  await page.waitForTimeout(200)
  await expect(progress).toContainText('第 1 音')
  await play(null)
  await page.waitForTimeout(100)
  await play(round.answers[0]!.midi)
  await expect(progress).toHaveText(/^第 2 音／/)
  await expect(staff.locator('.sight-reading-error-ring')).toHaveCount(0)
  expect(round.answers[1]!.midi).not.toBe(round.answers[0]!.midi)
  await page.waitForTimeout(550)
  await expect(progress).toHaveText(/^第 2 音／/)
  await expect(staff.locator('g.note[id]').nth(1)).toHaveAttribute('data-note-feedback', 'current')
  await play(null)
  await page.waitForTimeout(100)
  await play(round.answers[1]!.midi)
  await expect(progress).toHaveText(/^第 3 音／/)
  await expect(staff.locator('g.note[id]').nth(1)).toHaveAttribute('data-note-feedback', 'correct')
  await page.getByRole('button', { name: '关闭麦克风' }).click()
  await expect(meter).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { practiceMic: { stopped: boolean } }).practiceMic.stopped)).toBe(true)
  expect(await page.evaluate(() => Reflect.get(navigator, 'audioSession').type)).toBe('playback')
  await expect(progress).toHaveText(/^第 3 音／/)
  await expect(page.getByRole('group', { name: '顺序按键' })).toBeVisible()
  await page.getByRole('button', { name: '结束练习' }).click()
  await expect(page.getByRole('switch', { name: '麦克风' })).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('switch', { name: '麦克风' }).click()
  await page.getByRole('button', { name: '开始练习' }).click()
  await expect(progress).toHaveText(/^第 1 音／/)
  expect(await page.evaluate(() => (window as unknown as { practiceMic: { stopped: boolean } }).practiceMic.stopped)).toBe(false)
  await play(round.answers[0]!.midi + 12)
  await expect(progress).toHaveText(/^第 2 音／/)
  await expect(staff.locator('g.note[id]').first()).toHaveAttribute('data-note-feedback', 'correct')
  await page.waitForTimeout(550)
  await expect(progress).toHaveText(/^第 2 音／/)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  expect(await page.evaluate(() => (window as unknown as { practiceMic: { stopped: boolean } }).practiceMic.stopped)).toBe(true)
  await expect(page.getByRole('button', { name: '连接麦克风' })).toBeVisible()
})

test('stops a late microphone stream after capture is switched off', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => new Promise<MediaStream>(resolve => {
        Object.assign(window, {
          resolvePracticeMicrophone() {
            Reflect.get(navigator, 'audioSession').type = 'play-and-record'
            const context = new AudioContext()
            const output = context.createMediaStreamDestination()
            const track = output.stream.getAudioTracks()[0]!
            const stop = track.stop.bind(track)
            track.stop = () => {
              stop()
              Object.assign(window, { practiceMicrophoneStopped: true })
              void context.close()
            }
            resolve(output.stream)
          },
        })
      }),
    })
  })
  await page.goto('/tools/sight-reading')
  await page.getByRole('switch', { name: '麦克风' }).click()
  await page.getByRole('button', { name: '开始练习' }).click()
  await expect(page.getByText('请允许访问麦克风。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '关闭麦克风' }).click()
  await page.evaluate(() => Reflect.get(window, 'resolvePracticeMicrophone')())
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'practiceMicrophoneStopped'))).toBe(true)
  expect(await page.evaluate(() => Reflect.get(navigator, 'audioSession').type)).toBe('playback')
  await expect(page.getByRole('group', { name: '顺序按键' })).toBeVisible()
  await expect(page.getByRole('button', { name: '关闭麦克风' })).toHaveCount(0)
})

test('keeps manual buttons available when microphone permission is denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
    })
  })
  await page.goto('/tools/sight-reading')
  const microphone = page.getByRole('switch', { name: '麦克风' })
  const start = page.getByRole('button', { name: '开始练习' })
  await microphone.click()
  await start.click()
  await expect(page.getByText('无法使用麦克风，请检查权限或连接。')).toBeVisible()
  await page.getByRole('button', { name: '改用按钮' }).click()
  await expect(microphone).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: '口琴布局' })).toHaveCount(0)
  await start.click()
  await expect(page.getByRole('group', { name: '顺序按键' }).getByRole('button').first()).toBeEnabled()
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

async function expectSettingsLayout(page: Page, start: Locator) {
  await expectFits(page, start)
  const { width, height } = page.viewportSize()!
  const compactLandscape = width >= 540 && height <= 350
  const columns = await page.locator('.sight-reading-field').evaluateAll(fields => fields.map(field => {
    const title = field.firstElementChild!.getBoundingClientRect()
    const value = field.querySelector('.sight-reading-setting-value')!.getBoundingClientRect()
    return {
      titleTop: title.top, titleBottom: title.bottom, titleLeft: title.left, titleRight: title.right,
      valueTop: value.top, valueLeft: value.left, valueRight: value.right,
      width: value.width, height: value.height,
    }
  }))
  expect(columns).toHaveLength(8)
  for (const field of columns) {
    if (compactLandscape) {
      expect(field.valueLeft).toBeGreaterThan(field.titleRight)
    } else {
      expect(field.valueTop).toBeGreaterThan(field.titleBottom)
      expect(field.titleLeft).toBeCloseTo(field.valueLeft, 2)
    }
    expect(field.width).toBeCloseTo(columns[0]!.width, 1)
    expect(field.height).toBe(columns[0]!.height)
  }
  for (let index = 0; index + 1 < columns.length; index += 2) {
    expect(columns[index]!.valueTop).toBe(columns[index + 1]!.valueTop)
    expect(columns[index + 1]!.titleLeft - columns[index]!.valueRight).toBeGreaterThanOrEqual(8)
  }
  expect(new Set(columns.map(field => field.valueTop)).size).toBe(4)
  const button = (await start.boundingBox())!
  const form = (await start.locator('..').boundingBox())!
  const tempo = (await page.locator('.sight-reading-tempo').boundingBox())!
  const lastField = columns.at(-1)!
  expect(tempo.x).toBeCloseTo(form.x, 2)
  expect(tempo.width).toBeCloseTo(form.width, 2)
  expect(tempo.y).toBeGreaterThan(lastField.valueTop + lastField.height)
  expect(button.y).toBeGreaterThan(tempo.y + tempo.height)
  expect(button.x + button.width / 2).toBeCloseTo(form.x + form.width / 2, 2)
}

async function expectFits(page: Page, control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth - innerWidth,
    vertical: document.documentElement.scrollHeight - innerHeight,
  }))).toEqual({ horizontal: 0, vertical: 0 })
}

test('practice modes keep the settings panel, tabs and actions in place', async ({ page }) => {
  await page.goto('/tools/sight-reading')
  const tabs = page.getByRole('group', { name: '练习内容' })
  await expect(tabs).toBeVisible()
  const layout = () => page.locator('.sight-reading, .practice-kind button, .sight-reading-settings-actions button')
    .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  for (const size of [{ width: 320, height: 480 }, { width: 390, height: 844 }, { width: 568, height: 256 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(size)
    const before = await layout()
    expect(before[0].bottom).toBeGreaterThan(size.height - 20)
    for (const name of ['节奏', '练耳', '视奏']) {
      await tabs.getByRole('button', { name }).click()
      expect(await layout()).toEqual(before)
    }
    await expectFits(page, page.getByText('开始练习'))
  }
})

test('color review keeps paired palettes in sync at one pitch and reveals the matching degrees', async ({ page }) => {
  await page.goto('/tools/palettes')
  const rows = page.locator('.palette-staff')
  await expect(rows).toHaveCount(4)
  await expect(rows.first().locator('span').first()).toBeHidden()
  await page.getByRole('button', { name: '显示答案' }).click()
  const colors = ['', '', 'rgb(64, 157, 36)', 'rgb(239, 112, 0)', 'rgb(32, 85, 229)', 'rgb(224, 32, 32)', 'rgb(0, 157, 173)', 'rgb(234, 0, 189)']
  for (const i of [0, 1]) {
    const row = rows.nth(i * 2)
    await expect(row.locator('g.system')).toHaveCount(1)
    const answers = (await row.locator('span').allTextContents()).map(Number)
    expect([...answers].sort()).toEqual(Array(4).fill(i ? [3, 5, 7] : [2, 4, 6]).flat().sort())
    const heads = await row.locator('.notehead text').evaluateAll(nodes => nodes.map(n => ({
      fill: getComputedStyle(n).fill, y: Math.round(n.getBoundingClientRect().top),
    })))
    expect(heads.map(h => h.fill)).toEqual(answers.map(d => colors[d]))
    expect(new Set(heads.map(h => h.y)).size).toBe(1)
    const adjusted = rows.nth(i * 2 + 1)
    await expect(adjusted.locator('span')).toHaveText(answers.map(String))
    const previewColors = [...colors]
    previewColors[3] = 'rgb(222, 104, 0)'
    previewColors[6] = 'rgb(0, 164, 181)'
    expect(await adjusted.locator('.notehead text').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).fill)))
      .toEqual(answers.map(d => previewColors[d]))
  }
  await page.getByRole('button', { name: '重新打乱' }).click()
  await expect(rows.locator('span:visible')).toHaveCount(0)
})
