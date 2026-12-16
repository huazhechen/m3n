import { expect, it } from 'vitest'
import { solveScoreTrials } from './trial-search.js'
import { withScoreWidthCandidatePolicy } from './width-candidate-policy.js'
import { WidthSearchPruned } from './width-search-error.js'

const quality = { spacingCost: .25, voltaSplitCost: 0, overflowCost: 0, verticalCost: 0, bottomWhitespaceCost: 0, pageTurnCost: 0, totalCost: .25 }
const plans = [.2, .1, 2].map((tierCost, index) => ({
  tierCost, totalCost: tierCost, singlePage: index === 1, systemCount: 5, spacing: 6,
}))

it('uses the first completion to bound later work and restores proposal order on ties', () => {
  const seen: number[] = []
  const winner = solveScoreTrials(plans, 540, true, plan => plan.tierCost, (_, index, ceiling, maximum) => {
    seen.push(index)
    expect(ceiling).toBe(1)
    if (index === 0) expect(maximum).toBeCloseTo(.25)
    return { pages: 1, quality, index }
  })
  expect(seen).toEqual([1, 0])
  expect(winner?.trial.index).toBe(0)
})

it('applies the final width bound only to paged searches', () => {
  withScoreWidthCandidatePolicy({ widthBound: { width: 540, quality: .85 } }, () => {
    const run = (paged: boolean) => solveScoreTrials(plans, 600, paged, plan => plan.tierCost,
      () => ({ pages: 1, quality }))
    expect(() => run(true)).toThrow(WidthSearchPruned)
    expect(run(false)?.trial.quality).toEqual(quality)
  })
})

it('limits alternatives only during screening and revisits every competitive seed in the full solve', () => {
  const candidates = Array.from({ length: 6 }, (_, i) => ({
    systemCount: i < 3 ? 20 : 21, spacing: 6, totalCost: .1, tierCost: .1,
  }))
  const run = () => {
    const seen: number[] = []
    solveScoreTrials(candidates, 540, true, plan => plan.tierCost, (_, i) => {
      seen.push(i)
      return { pages: 2, quality }
    })
    return seen
  }
  expect(withScoreWidthCandidatePolicy({ screen: { kind: 'nearby', rows: 20, width: 540, perCount: 1 } }, run))
    .toEqual([0, 1, 3])
  expect(run()).toEqual([0, 1, 2, 3, 4, 5])
})

it('prefers an intact volta when the extra spacing cost is smaller than one split', () => {
  const winner = solveScoreTrials(plans.slice(0, 2), 540, true, plan => plan.tierCost, (_, index) => {
    const spacingCost = index ? .255 : .25, voltaSplitCost = index ? 0 : .01
    return { pages: 1, quality: { ...quality, spacingCost, voltaSplitCost, totalCost: spacingCost + voltaSplitCost }, index }
  })
  expect(winner?.trial.index).toBe(1)
})
