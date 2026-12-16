import { expect, it } from 'vitest'
import { scoreVisualDensity } from './reading-density.js'
import { scoreFullWidthSpacing, scoreSpacingRows } from './quality.js'
import { scoreHorizontalComfort } from './policy.js'
import { prepareScoreRowSearch } from './tier-breaking.js'

const anchors = (step: number, count = 33) => Array.from({ length: count }, (_, index) => index * step)

it('charges each complete eight-column window by squared shortfall at reference width', () => {
  expect(scoreVisualDensity(anchors(10, 7), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(15, 8), 640)).toBe(4 / 16)
  expect(scoreVisualDensity(anchors(13), 640)).toBe(26)
  expect(scoreVisualDensity(anchors(15), 640)).toBe(26 * 4 / 16)
  expect(scoreVisualDensity(anchors(16.5), 640)).toBe(26 * .25 / 16)
  expect(scoreVisualDensity(anchors(17), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(21), 640)).toBe(0)
  expect(scoreVisualDensity(anchors(7.5).map(x => x + 4), 320)).toBe(26 * 4 / 16)
})

it('prefers evenly spaced windows to concentrating the same shortage in a tight burst', () => {
  // The two overlapping windows average 13 and 18, or 15.5 and 15.5.
  const split = scoreVisualDensity([0, 20, 45, 53, 60, 71, 84, 91, 146], 640)
  const even = scoreVisualDensity([0, 37.5, 45, 53, 60, 71, 84, 108.5, 146], 640)
  expect(even).toBeLessThan(split)
  expect(even).toBe(2 * 1.5 ** 2 / 16)
  expect(split).toBe(1)
})

it('keeps a local burst visible even when the remaining columns are widely spaced', () => {
  const tight = anchors(12, 8)
  expect(scoreVisualDensity([...tight, 140, 170, 200], 640)).toBe(scoreVisualDensity(tight, 640))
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
