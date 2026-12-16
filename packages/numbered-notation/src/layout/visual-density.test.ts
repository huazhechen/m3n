import { expect, it } from 'vitest'
import { scoreVisualDensity } from './reading-density.js'
import { scoreFullWidthSpacing, scoreSpacingRows } from './quality.js'
import { scoreHorizontalComfort } from './policy.js'
import { prepareScoreRowSearch } from './tier-breaking.js'

const anchors = (step: number, count = 33) => Array.from({ length: count }, (_, index) => index * step)

it('normalizes music columns to page width and smooths the 15–21 px band', () => {
  expect(scoreVisualDensity(anchors(10, 7), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(15, 8), 640)).toBe((7 / 32) ** 4 + (1 / 8) ** 2)
  expect(scoreVisualDensity(anchors(15), 640)).toBe(1 + (26 / 8) ** 2)
  expect(scoreVisualDensity(anchors(16.5), 640)).toBe(.84375 ** 4 + (26 * .25 / 8) ** 2)
  expect(scoreVisualDensity(anchors(18), 640)).toBe(.5 ** 4)
  expect(scoreVisualDensity(anchors(21), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(9).map(x => x + 4), 320)).toBe(.5 ** 4)
})

it('charges a dense run even when the overall mean advance is comfortable', () => {
  const row = (step: (index: number) => number) => {
    const xs = [0]
    for (let i = 0; i < 32; i++) xs.push(xs[i]! + step(i))
    return scoreVisualDensity(xs, 640)
  }
  expect(row(i => i < 16 ? 12 : 32)).toBeGreaterThan(row(i => i % 2 ? 12 : 32))
  // Eleven fully tight windows, then one at 12 + 24/7 px.
  expect(row(i => i < 16 ? 12 : 24)).toBeCloseTo(.5 ** 4 + ((11 + (5 - 24 / 7) / 2) / 8) ** 2, 12)
  expect(row(i => i % 2 ? 12 : 24)).toBeCloseTo(.5 ** 4, 12)
})

it.each(['numbered', 'staff'] as const)('combines both costs consistently for %s proposals, bounds and endings', notation => {
  const comfort = scoreHorizontalComfort(notation)
  const gaps = [9], visualDensityCost = 3
  const search = prepareScoreRowSearch(1, comfort, () => ({ gaps, visualDensityCost, density: .5 }))
  const cost = scoreFullWidthSpacing([{ rhythmicGaps: gaps, fullWidthVisualDensityCost: 3, visualDensityCost: 0 }], comfort)
  expect(cost.spacingCrampedCost).toBe(5)
  expect(search.intervalCost(0, { end: 1, density: .5 })).toBe(5)
  expect(search.horizontal([1]).spacingCost).toBe(cost.spacingCost)
  expect(scoreSpacingRows([{ gaps, width: 1, available: 1, visualDensityCost: 0 }], comfort).spacingCrampedCost).toBe(4)
})

it('normalizes accidental clearances and limits the effect of isolated pairs', () => {
  const sample = (gaps: number[]) => scoreVisualDensity(anchors(22), 640, gaps)
  expect(sample([12, 16])).toBe(0)
  expect(sample([0])).toBe(0)
  expect(sample(Array(10).fill(6))).toBe(0)
  expect(sample(Array(12).fill(6))).toBe(3)
  expect(sample(Array(16).fill(6))).toBe(4.5)
  expect(sample(Array(24).fill(6))).toBe(sample(Array(16).fill(6)))
  expect(scoreVisualDensity(anchors(11), 320, Array(12).fill(3))).toBe(3)
})

it.each(['numbered', 'staff'] as const)('reduces rhythmic pressure only with enough open positions for %s', notation => {
  const comfort = scoreHorizontalComfort(notation)
  const cramped = (count: number, visualDensityCost?: number) => scoreFullWidthSpacing([
    { rhythmicGaps: Array(count).fill(9), visualDensityCost },
  ], comfort).spacingCrampedCost
  expect(cramped(6, 0)).toBe(4)
  expect(cramped(16)).toBe(4)
  expect(cramped(16, 0)).toBe(2.5)
  expect(cramped(16, scoreVisualDensity(anchors(15, 17), 640))).toBeGreaterThan(4)
})

it('retains a clearance floor for repeated narrow pairs on rhythmically open rows', () => {
  const tight = Array(12).fill(6)
  const cost = (gap: number) => scoreVisualDensity(anchors(22), 640, tight, Array(16).fill(gap))
  expect(cost(14)).toBeCloseTo(.22)
  expect(cost(12)).toBeCloseTo(.22)
  expect(cost(11)).toBe(2.25)
  expect(cost(10)).toBe(4.5)
  expect(cost(9)).toBe(4.5)
  expect(scoreVisualDensity(anchors(15), 640, tight, [11, 13])).toBeCloseTo(Math.hypot(scoreVisualDensity(anchors(15), 640), .22))
})

it('scales narrow pairs to the display width and ignores sparse losses', () => {
  const cost = (gaps: number[]) => scoreVisualDensity(anchors(22), 640, gaps, [15])
  expect(cost(Array(7).fill(0))).toBe(0)
  expect(cost(Array(16).fill(8))).toBe(0)
  expect(cost(Array(8).fill(5))).toBe(.22)
  expect(cost(Array(8).fill(0))).toBe(.22)
  expect(scoreVisualDensity(anchors(11), 320, Array(8).fill(2.5), [15])).toBe(.22)
})

it('preserves mild rhythmic losses and keeps the corrected cost monotone', () => {
  const cost = (gap: number) => scoreFullWidthSpacing([
    { rhythmicGaps: Array(16).fill(gap), visualDensityCost: 0 },
  ], scoreHorizontalComfort()).spacingCrampedCost
  expect(cost(10.5)).toBe(1)
  expect(cost(11.25)).toBe(.25)
  for (let i = 1; i <= 24; i++) expect(cost(12 - i / 4)).toBeGreaterThan(cost(12 - (i - 1) / 4))
})
