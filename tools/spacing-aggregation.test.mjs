import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareSpacingAggregation } from './lib/spacing-aggregation.mjs'

test('aggregation comparison holds geometry and curves fixed, including full-width tails', () => {
  const lines = [
    { fullWidthRhythmicGaps: Array(100).fill(24), fullWidthRhythmicGap: 24, rhythmicGaps: [8] },
    { fullWidthRhythmicGaps: [72, 72], fullWidthRhythmicGap: 72, rhythmicGaps: [16] },
  ]
  const cost = compareSpacingAggregation(lines, { reference: 16, tight: 8, minimum: 16, maximum: 24 })
  assert.equal(cost.interval.spacingExpandedCost, 2 / 102)
  assert.equal(cost.row.spacingExpandedCost, .5)
  assert.equal(cost.row.spacingUnevenCost, cost.interval.spacingUnevenCost)
  assert.equal(cost.row.endingWhitespaceCost, 0)
  assert.deepEqual(compareSpacingAggregation([...lines, ...lines], { reference: 16, tight: 8 }).row, cost.row)
  assert.throws(() => compareSpacingAggregation([{ rhythmicGaps: [16] }], { reference: 16, tight: 8 }), /Full-width/)
})

test('both aggregation trials include full-width visual density only', () => {
  const costs = compareSpacingAggregation([
    { fullWidthRhythmicGaps: [18], fullWidthVisualDensityCost: 1, visualDensityCost: 3 },
    { fullWidthRhythmicGaps: [18, 18], fullWidthVisualDensityCost: 0 },
  ], { reference: 18, tight: 6, minimum: 12, maximum: 24 })
  assert.equal(costs.row.spacingCost, Math.sqrt(.5))
  assert.equal(costs.interval.spacingCost, costs.row.spacingCost)
})
