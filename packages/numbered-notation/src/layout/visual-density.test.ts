import { expect, it } from 'vitest'
import { scoreVisualDensity } from './reading-density.js'
import { scoreFullWidthSpacing, scoreSpacingRows } from './quality.js'
import { scoreHorizontalComfort } from './policy.js'
import { prepareScoreRowSearch } from './tier-breaking.js'

const anchors = (step: number, count = 33) => Array.from({ length: count }, (_, index) => index * step)

it('normalizes music columns to page width and smooths the 15–21 px band', () => {
  expect(scoreVisualDensity(anchors(10, 7), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(15, 8), 640)).toBe((7 / 32) ** 4)
  expect(scoreVisualDensity(anchors(15), 640)).toBe(1)
  expect(scoreVisualDensity(anchors(16.5), 640)).toBe(.84375 ** 4)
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
  // Mirrored advances around the midpoint yield complementary window scores.
  expect(row(i => i < 16 ? 12 : 24)).toBeCloseTo(.5 ** 4, 12)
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
