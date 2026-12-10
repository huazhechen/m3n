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
  expect(cost.spacingExpandedCost).toBe(.5)
  expect(cost.spacingCrampedCost).toBe(0)
  expect(cost.spacingUnevenCost).toBe(0)
  expect(cost.endingWhitespaceCost).toBe(0)
  expect(cost).toEqual(scoreSpacingRows(rows.map(row => ({ gap: row.fullWidthRhythmicGap, gaps: row.fullWidthRhythmicGaps, width: 100, available: 100 })), comfort))
  expect(scoreFullWidthSpacing([...rows, ...rows], comfort)).toEqual(cost)
})

it('derives staff comfort from its highest minimum-gap tier', () => {
  const staff = scoreLayoutConfig.staff
  expect(staff.noteGapCandidates.map(gap => gap * staff.space)).toEqual([6, 12, 18])
  expect(staff.horizontalComfort).toEqual({ minimum: 18, maximum: 27 })
  for (const gap of [18, 22.5, 27]) {
    expect(scoreNumberedSpacing([gap], 18, 6, [gap], staff.horizontalComfort).spacingCost).toBe(0)
  }
  expect(scoreNumberedSpacing([6], 18, 6, [6], staff.horizontalComfort).spacingCrampedCost).toBe(1)
  expect(scoreNumberedSpacing([30], 18, 6, [30], staff.horizontalComfort).spacingExpandedCost).toBeCloseTo(((30 / 27 - 1) / 2) ** 2)
  expect(scoreNumberedSpacing([12]).spacingCrampedCost).toBeGreaterThan(0)
})

it.each(['numbered', 'staff'] as const)('scores horizontal discomfort in both directions and vertical crowding only for %s', notation => {
  const config = scoreLayoutConfig[notation]
  const scale = notation === 'staff' ? scoreLayoutConfig.staff.space : 1
  const tight = config.noteGapCandidates[0]! * scale
  const lower = config.noteGapCandidates.at(-1)! * scale, upper = lower * 1.5
  const horizontal = (gap: number) => scoreNumberedSpacing([gap], lower, tight, [gap])
  for (const fraction of [0, .25, .5, .75, 1, 1.5]) {
    expect(horizontal(lower - fraction * (lower - tight)).spacingCrampedCost).toBeCloseTo(fraction ** 2)
    expect(horizontal(upper * (1 + fraction)).spacingExpandedCost).toBeCloseTo((fraction / 2) ** 2)
    const vertical = scoreVerticalSpacing(notation)
    expect(scoreVerticalCost(vertical.comfortable - fraction * (vertical.comfortable - vertical.minimum), vertical)).toBeCloseTo((fraction / (notation === 'staff' ? 2 : 1)) ** 2)
    expect(scoreVerticalCost(vertical.maximum * (1 + fraction), vertical)).toBe(0)
  }
})

it('uses staff S for vertical spacing while numbered retains M', () => {
  expect(scoreVerticalSpacing('staff')).toEqual({ minimum: 15, comfortable: 22.5, maximum: 30 })
  expect(scoreVerticalSpacing('numbered')).toEqual({ minimum: 12, comfortable: 24, maximum: 36, crowdingSpanRatio: 1 })
  const spacing = scoreVerticalSpacing('staff')
  expect(scoreVerticalCost(15, spacing)).toBe(.25)
  expect(scoreVerticalCost(22.5, spacing)).toBe(0)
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
    const minimum = compact ? notation === 'staff' ? 6 : 8 : notation === 'staff' ? 18 : 12
    const acceptsHardMinimum = compact && notation === 'staff'
    const maximum = notation === 'staff' ? 27 : 24
    expect(comfort.minimum).toBe(minimum)
    expect(comfort.maximum).toBe(maximum)
    expect(scoreVerticalSpacing(notation)).toEqual(vertical)
    const cost = (gap: number) => scoreNumberedSpacing([gap], comfort.reference, comfort.tight, [gap], comfort)
    expect(cost(minimum).spacingCost).toBe(0)
    expect(cost(maximum).spacingCost).toBe(0)
    expect(cost(comfort.tight).spacingCrampedCost).toBe(acceptsHardMinimum ? 0 : 1)
    expect(cost((minimum + comfort.tight) / 2).spacingCrampedCost).toBeCloseTo(acceptsHardMinimum ? 0 : .25)
    expect(cost(maximum * 2).spacingExpandedCost).toBe(.25)
    expect(cost(maximum * 3).spacingExpandedCost).toBe(1)
    expect(cost(maximum * 5).spacingExpandedCost).toBe(4)
    expect(cost(0).spacingCrampedCost).toBe(acceptsHardMinimum ? 0 : (minimum / (minimum - comfort.tight)) ** 2)
    expect(scoreVerticalCost(vertical.minimum, vertical)).toBe(compact ? 0 : notation === 'staff' ? .25 : 1)
  })
})
