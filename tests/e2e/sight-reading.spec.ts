import { expect, test } from './fixtures'
import { DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound } from '../../src/lib/sight-reading'
import type { Locator, Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true })

test('fits settings, practice, and confirmed results in portrait and landscape', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.addInitScript(() => { Math.random = () => .5 })
  await page.clock.install()
  await page.goto('/tools/sight-reading')
  await expect(page.getByRole('heading', { name: '五线谱首调读谱' })).toBeVisible()
  const start = page.getByRole('button', { name: '开始练习' })
  await expectFits(page, start)
  const range = page.getByLabel('音域')
  await expect(range).toHaveValue('1')
  await page.getByLabel('调性').selectOption('C#')
  await range.selectOption('0')
  await range.selectOption('3')
  await page.getByLabel('复杂节奏').check()
  await page.getByLabel('临时升降号').check()
  await start.click()

  const paper = page.getByRole('img', { name: '四小节练习谱' })
  const round = generateSightReadingRound({
    ...DEFAULT_SIGHT_READING_SETTINGS, key: 'C#', ledgerLines: 3, complexRhythm: true, accidentals: true,
  }, () => .5)
  const staff = paper.locator('svg[data-notation="staff"]')
  await expect(staff).toBeVisible()
  await expect(paper.locator('g.measure')).toHaveCount(4)
  await expect(paper.locator('g.note[id]')).toHaveCount(round.answers.length)
  await expect(page.getByText('C♯ 大调 · 1 = C♯')).toBeVisible()
  const degrees = page.getByRole('group', { name: '唱名' })
  const answerButton = (value: number) => degrees.getByRole('button', { name: String(value), exact: true })
  await expect(degrees.getByRole('button')).toHaveCount(7)
  await expect(paper.locator('.sight-reading-current')).toHaveCount(1)
  await expect(paper.locator('.sight-reading-current .notehead text')).toHaveCSS('fill', 'rgb(0, 119, 110)')
  await expectFits(page, answerButton(7))
  expect((await staff.boundingBox())!.width).toBeLessThanOrEqual((await paper.locator('..').boundingBox())!.width)
  expect((await answerButton(7).boundingBox())!.width).toBeGreaterThanOrEqual(44)
  await page.setViewportSize({ width: 320, height: 420 })
  await expectFits(page, answerButton(7))
  await expect(paper.locator('g.system')).toHaveCount(2)
  const occupiedWidth = await staff.evaluate(svg => {
    const viewport = (svg as SVGSVGElement).viewBox.baseVal
    return viewport.width * (svg as SVGSVGElement).getScreenCTM()!.a
  })
  expect(occupiedWidth).toBeGreaterThan(240)

  const firstNote = await paper.locator('.sight-reading-current').getAttribute('id')
  const mistaken = round.answers[0]!.degree % 7 + 1
  await answerButton(mistaken).tap()
  await expect(page.getByRole('status').filter({ hasText: '不对，再试一次' })).toBeVisible()
  await expect(paper.locator('.sight-reading-current')).toHaveAttribute('id', firstNote!)
  await expect(paper.locator('.sight-reading-retry')).toHaveCount(1)
  for (const [index, answer] of round.answers.entries()) {
    if (index === 1) await page.keyboard.press(String(answer.degree % 7 + 1))
    if (answer.accidental === '#') await page.keyboard.press('+')
    if (answer.accidental === 'b') await page.keyboard.press('-')
    await page.keyboard.press(String(answer.degree))
  }
  await expect(page.getByRole('heading', { name: '第 1 轮得分' })).toBeVisible()
  await expect(paper).toHaveCount(0)
  const confirm = page.getByRole('button', { name: '确认', exact: true })
  await expectFits(page, confirm)
  await page.getByRole('button', { name: '下一处' }).tap()
  await expect(page.getByRole('status')).toHaveText(/错音 2\/2 · 第 2 音/)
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
  await expect(page.getByLabel('调性')).toHaveValue('C#')
  await expect(range).toHaveValue('3')
  await expectFits(page, start)
})

async function expectFits(page: Page, control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth - innerWidth,
    vertical: document.documentElement.scrollHeight - innerHeight,
  }))).toEqual({ horizontal: 0, vertical: 0 })
}
