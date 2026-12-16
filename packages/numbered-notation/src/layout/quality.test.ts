import { expect, it } from 'vitest'
import { scoreLayoutConfig } from '../score-layout-config.js'
import { scoreHorizontalComfort, scoreReadingLayout, scoreVerticalSpacing, scoreVerticalCost } from './policy.js'
import { withScoreWidthCandidatePolicy } from './width-candidate-policy.js'
import { scoreBottomWhitespace, scoreNumberedSpacing, scoreFullWidthSpacing, scoreSpacingRows } from './quality.js'

it.each(['numbered', 'staff'] as const)('gives sparse and dense full-width rows the same comfort vote (%s)', notation => {
  const comfort = scoreHorizontalComfort(notation), maximum = comfort.maximum
  const rows = [
    { fullWidthRhythmicGaps: Array<number>(100).fill(maximum), fullWidthRhythmicGap: maximum, rhythmicGaps: [comfort.tight] },
    { fullWidthRhythmicGaps: [3 * maximum, 3 * maximum], fullWidthRhythmicGap: maximum, rhythmicGaps: [comfort.reference] },
  ]
  const cost = scoreFullWidthSpacing(rows, comfort)
  expect(cost.spacingExpandedCost).toBe(1)
  expect(cost.spacingCrampedCost).toBe(0)
  expect(cost.spacingUnevenCost).toBe(0)
  expect(cost.endingWhitespaceCost).toBe(0)
  expect(cost).toEqual(scoreSpacingRows(rows.map(row => ({ gap: row.fullWidthRhythmicGap, gaps: row.fullWidthRhythmicGaps, width: 100, available: 100 })), comfort))
  expect(scoreFullWidthSpacing([...rows, ...rows], comfort)).toEqual(cost)
})

it('uses shared comfort independently of the staff minimum-gap tiers', () => {
  const staff = scoreLayoutConfig.staff
  expect(staff.noteGapCandidates.map(gap => gap * staff.space)).toEqual([6, 12, 18])
  const comfort = scoreHorizontalComfort('staff')
  expect(comfort).toEqual({ reference: 18, tight: 6, minimum: 12, maximum: 24 })
  for (const gap of [12, 18, 24]) {
    expect(scoreNumberedSpacing([gap], 18, 6, [gap], comfort).spacingCost).toBe(0)
  }
  expect(scoreNumberedSpacing([6], 18, 6, [6], comfort).spacingCrampedCost).toBe(16)
  expect(scoreNumberedSpacing([30], 18, 6, [30], comfort).spacingExpandedCost).toBeCloseTo(2 * ((30 / 24 - 1) / 2) ** 2)
  expect(scoreNumberedSpacing([12]).spacingCrampedCost).toBeGreaterThan(0)
})

it.each(['numbered', 'staff'] as const)('scores horizontal discomfort in both directions and vertical crowding only for %s', notation => {
  const config = scoreLayoutConfig[notation]
  const scale = notation === 'staff' ? scoreLayoutConfig.staff.space : 1
  const tight = config.noteGapCandidates[0]! * scale
  const lower = config.noteGapCandidates.at(-1)! * scale, upper = lower * 1.5
  const horizontal = (gap: number) => scoreNumberedSpacing([gap], lower, tight, [gap])
  for (const fraction of [0, .25, .5, .75, 1, 1.5]) {
    expect(horizontal(lower - fraction * (lower - tight)).spacingCrampedCost).toBeCloseTo(4 * fraction ** 2)
    expect(horizontal(upper * (1 + fraction)).spacingExpandedCost).toBeCloseTo(fraction ** 2 / 2)
    const vertical = scoreVerticalSpacing(notation)
    expect(scoreVerticalCost(vertical.comfortable - fraction * (vertical.comfortable - vertical.minimum), vertical)).toBeCloseTo(fraction ** 2)
    expect(scoreVerticalCost(vertical.maximum * (1 + fraction), vertical)).toBe(0)
  }
})

it('uses shared M-based vertical spacing independently of staff S', () => {
  expect(scoreVerticalSpacing('staff')).toEqual({ minimum: 12, comfortable: 24, maximum: 36, crowdingSpanRatio: 2 })
  expect(scoreVerticalSpacing('numbered')).toEqual({ minimum: 12, comfortable: 24, maximum: 36, crowdingSpanRatio: 2 })
  const spacing = scoreVerticalSpacing('staff')
  expect(scoreVerticalCost(12, spacing)).toBe(1)
  expect(scoreVerticalCost(24, spacing)).toBe(0)
  expect(scoreVerticalCost(30, spacing)).toBe(0)
})


it('normalizes linear page tails to 0–1 per page and sums them without a coefficient', () => {
  for (const ratio of [0, .1, .12, .5, 1]) {
    const bottom = 20 + 160 * (1 - ratio)
    expect(scoreBottomWhitespace([bottom], 200, 20)).toBeCloseTo(ratio, 12)
    expect(scoreBottomWhitespace([bottom, bottom], 200, 20)).toBeCloseTo(2 * ratio, 12)
  }
  expect(scoreBottomWhitespace([500], 200, 20)).toBe(0)
  expect(scoreBottomWhitespace([], 200, 20)).toBe(0)
  expect(scoreBottomWhitespace([100], Infinity, 20)).toBe(0)
})

it.each(['numbered', 'staff'] as const)('scores each mode comfort band and preserves geometry and stretch anchors (%s)', notation => {
  const vertical = scoreVerticalSpacing(notation)
  for (const compact of [false, true]) withScoreWidthCandidatePolicy(scoreReadingLayout(compact), () => {
    const comfort = scoreHorizontalComfort(notation)
    const minimum = 12
    const maximum = 24
    expect(comfort.minimum).toBe(minimum)
    expect(comfort.maximum).toBe(maximum)
    expect(scoreVerticalSpacing(notation)).toEqual(vertical)
    const cost = (gap: number) => scoreNumberedSpacing([gap], comfort.reference, comfort.tight, [gap], comfort)
    expect(cost(minimum).spacingCost).toBe(0)
    expect(cost(maximum).spacingCost).toBe(0)
    expect(cost(10.5).spacingCrampedCost).toBe(1)
    expect(cost(9).spacingCrampedCost).toBe(4)
    expect(cost(comfort.tight).spacingCrampedCost).toBe(16)
    expect(cost(maximum * 2).spacingExpandedCost).toBe(.5)
    expect(cost(maximum * 3).spacingExpandedCost).toBe(2)
    expect(cost(maximum * 5).spacingExpandedCost).toBe(8)
    expect(cost(0).spacingCrampedCost).toBe(64)
    expect(scoreVerticalCost(vertical.minimum, vertical)).toBe(1)
  })
})

it.each(['numbered', 'staff'] as const)('scales the variance of local shortfalls with row crowding (%s)', notation => {
  const comfort = scoreHorizontalComfort(notation)
  const cost = (gaps: number[]) => scoreFullWidthSpacing([{ rhythmicGaps: gaps }], comfort).spacingCrampedCost
  // One to four one-unit shortfalls in a four-interval row.
  expect(cost([9, 12, 12, 12])).toBe(.4375)
  expect(cost([9, 12, 24, 12])).toBe(.4375)
  expect(cost([9, 9, 12, 12])).toBe(1.5)
  expect(cost([9, 9, 9, 12])).toBe(2.8125)
  expect(cost([9, 9, 9, 9])).toBe(4)
  // Mixed intervals at and beyond the threshold retain the full mean square.
  expect(cost([6, 12])).toBe(8)
  expect(cost([6, 9])).toBe(10)
  expect(cost([10.5, 10.5])).toBe(1)
})
