import { expect, it } from 'vitest'
import { comfortWidthDeviation, measureComfortWidth, scoreWidthVariation } from './comfort-width.js'
import { scoreHorizontalComfort } from './policy.js'
import { scoreFullWidthSpacing, scoreSpacingRows } from './quality.js'
import { prepareScoreRowSearch } from './tier-breaking.js'

it('finds the reference on a measured curve on either side of the current frame', () => {
  const measure = (width: number) => 6 + Math.max(0, width - 100) ** 2 / 1200
  for (const width of [90, 150, 220, 400]) {
    expect(measureComfortWidth(80, width, measure(width), 18, measure)).toBeCloseTo(220, 7)
  }
  expect(measureComfortWidth(80, 160, 25, 18, () => 25)).toBe(80)
  expect(measureComfortWidth(80, 160, undefined, 18, () => undefined)).toBe(80)
  expect(measureComfortWidth(80, 160, 6, 18, () => 6)).toBe(80)
})

it('charges four times population variance of signed width differences', () => {
  const a = comfortWidthDeviation(90, 100), b = comfortWidthDeviation(220, 200)
  expect(scoreWidthVariation([])).toBe(0)
  expect(scoreWidthVariation([a, a])).toBe(0)
  expect(scoreWidthVariation([a, b, a, b])).toBeCloseTo(.04)
})

it.each(['numbered', 'staff'] as const)('matches preflight and full-width scoring inside the comfort band (%s)', notation => {
  const comfort = scoreHorizontalComfort(notation)
  const rows = [90, 110].map(comfortWidth => ({
    comfortWidth, gap: 18, gaps: [18], available: 100, density: .5, width: 100,
  }))
  const search = prepareScoreRowSearch(2, comfort, start => rows[start]!)
  const full = scoreFullWidthSpacing(rows.map(row => ({
    comfortWidth: row.comfortWidth, availableWidth: row.available,
    fullWidthRhythmicGap: row.gap, fullWidthRhythmicGaps: row.gaps,
  })), comfort)
  expect(full.spacingUnevenCost).toBeCloseTo(.04)
  expect(full.rowRhythmicGapStandardDeviation).toBe(0)
  expect(search.horizontal([1, 2]).spacingCost).toBe(full.spacingCost)
  expect(scoreSpacingRows(rows.map(row => ({ ...row, width: row.comfortWidth })), comfort).spacingUnevenCost).toBe(0)
})
