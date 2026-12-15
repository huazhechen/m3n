import { expect, it } from 'vitest'
import { minimumScorePlanBound, orderScoreSpacingTrials, scoreSpacingTrialPageCeiling, compareScoreSpacingTrials as compare, type ScoreSpacingTrial } from './spacing-trials.js'
import { scorePageCost } from './quality.js'

it('combines paper and spacing cost before the looser spacing tie breaker', () => {
  expect(compare({ pages: 1, cost: 100, spacing: 8 }, { pages: 2, cost: 0, spacing: 16 })).toBeGreaterThan(0)
  expect(compare({ pages: 1, cost: 1, spacing: 8 }, { pages: 1, cost: 2, spacing: 16 })).toBeLessThan(0)
  expect(compare({ pages: 1, cost: 1, spacing: 16 }, { pages: 1, cost: 1, spacing: 8 })).toBeLessThan(0)
})

it('retains deterministic ordering for infeasible and exactly tied trials', () => {
  const rejected = { pages: Infinity, cost: 1, spacing: 8 }
  expect(compare({ pages: 2, cost: 100, spacing: 8 }, rejected)).toBeLessThan(0)
  expect(compare(rejected, { ...rejected, spacing: 16 })).toBeGreaterThan(0)
  expect(compare(rejected, rejected)).toBe(0)
})

it('prefers the loose tier across arithmetic roundoff, including page-bound ties', () => {
  const tight = { pages: 1, cost: .0045, spacing: 8 }
  const loose = { pages: 1, cost: .0045 + 2e-17, spacing: 16 }
  expect(compare(loose, tight)).toBeLessThan(0)
  expect(compare(tight, loose)).toBeGreaterThan(0)
  expect(compare({ ...loose, cost: .004501 }, tight)).toBeGreaterThan(0)
})

it('charges one for the first extra page with decreasing marginal cost', () => {
  expect(scorePageCost(1)).toBe(0)
  expect(scorePageCost(2)).toBeCloseTo(1)
  expect(scorePageCost(3) - scorePageCost(2)).toBeLessThan(1)
  expect(scorePageCost(4) - scorePageCost(3)).toBeLessThan(scorePageCost(3) - scorePageCost(2))
  expect(compare({pages:1,cost:.9,spacing:8},{pages:2,cost:0,spacing:16})).toBeLessThan(0)
  expect(compare({pages:1,cost:1.1,spacing:8},{pages:2,cost:0,spacing:16})).toBeGreaterThan(0)
})

it('derives a page ceiling only from a losing combined lower bound including tie order', async () => {
  const { scoreSpacingTrialPageCeiling } = await import('./spacing-trials.js')
  for (const cost of [0, .1, 1, 3]) for (const spacing of [.8, 1.2, 1.6])
    for (const pages of [1, 2, 3, 6]) for (const incumbentCost of [0, .5, 2.1]) for (const incumbentSpacing of [.8, 1.2, 1.6]) {
      const incumbent = { pages, cost: incumbentCost, spacing: incumbentSpacing }
      const ceiling = scoreSpacingTrialPageCeiling(cost, spacing, incumbent, 12)
      for (let candidatePages = 1; candidatePages <= 12; candidatePages++)
        if (ceiling !== undefined && candidatePages > ceiling)
          for (const vertical of [0, .2, 1]) expect(compare({ pages: candidatePages, cost: cost + vertical, spacing }, incumbent)).toBeGreaterThanOrEqual(0)
    }
})

it('keeps affordable extra pages and narrower score ties under exact global bounds', async () => {
  const { scoreWidthCandidateCanWin, scoreWidthCandidatePageCeiling } = await import('./spacing-trials.js')
  const { scorePageCost } = await import('./quality.js')
  const bound = { width: 600, quality: 1 / (1 + 2.1) }
  expect(scoreWidthCandidateCanWin(606, 0, 2, bound)).toBe(true)
  const tie = { width: 600, quality: 1 / (1 + .25 + scorePageCost(2)) }
  expect(scoreWidthCandidateCanWin(594, .25, 2, tie)).toBe(true)
  expect(scoreWidthCandidateCanWin(606, .25, 2, tie)).toBe(false)
  // A roundoff-level difference is never sufficient to omit geometry.
  expect(scoreWidthCandidatePageCeiling(606, .25, 2, tie)).toBeUndefined()
  for (const width of [528, 600, 720]) for (const cost of [0, .1, .5, 2, 5])
    for (const pages of [1, 2, 4]) for (const incumbentCost of [0, .2, 3]) {
      const incumbent = { width: 600, quality: 1 / (1 + incumbentCost + scorePageCost(pages)) }
      const ceiling = scoreWidthCandidatePageCeiling(width, cost, 12, incumbent)
      if (ceiling !== undefined) for (let page = ceiling + 1; page <= 12; page++)
        for (const vertical of [0, .1, 1]) expect(scoreWidthCandidateCanWin(width, cost + vertical, page, incumbent)).toBe(false)
    }
})


it('preserves the original three-tier reduction when priority reverses a chain of roundoff ties', () => {
  const trials = [
    { pages: 1, cost: 1.2, spacing: 8 },
    { pages: 2, cost: .2 + 48 * Number.EPSILON, spacing: 12 },
    { pages: 1, cost: 1.2 + 96 * Number.EPSILON, spacing: 16 },
  ]
  expect(compare(trials[1]!, trials[0]!)).toBeLessThan(0)
  expect(compare(trials[2]!, trials[1]!)).toBeLessThan(0)
  expect(compare(trials[2]!, trials[0]!)).toBeGreaterThan(0)
  const replay = (items: ScoreSpacingTrial[]) => items.reduce((best, item) => compare(item, best) < 0 ? item : best)
  const run = (items: ScoreSpacingTrial[], lower: number[], reorderedTrials = items.length) => {
    const completed: ScoreSpacingTrial[] = []
    let incumbent: ScoreSpacingTrial | undefined
    for (const { trial, index } of orderScoreSpacingTrials(items, (_, index) => lower[index]!)) {
      const ceiling = scoreSpacingTrialPageCeiling(lower[index]!, trial.spacing, incumbent, 6, reorderedTrials)
      if (ceiling !== undefined && trial.pages > ceiling) continue
      completed[index] = trial
      if (!incumbent || compare(trial, incumbent) < 0) incumbent = trial
    }
    return replay(completed.filter(Boolean))
  }
  expect(run(trials, [1.2, trials[1]!.cost, .1], 1)).not.toEqual(replay(trials))
  expect(run(trials, [1.2, trials[1]!.cost, .1])).toEqual(replay(trials))
  let seed = 123456
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
  for (let repeat = 0; repeat < 5000; repeat++) {
    const near = repeat % 2 === 0
    const items = [8, 12, 16].map(spacing => ({ pages: near ? 1 : 1 + Math.floor(random() * 4),
      cost: near ? 1 + Math.floor(random() * 512) * Number.EPSILON : random() * 4, spacing }))
    const lower = items.map(item => Math.max(0, item.cost - random()))
    expect(run(items, lower)).toEqual(replay(items))
  }
})

it('refines every competitive page floor and skips only proven losses', () => {
  const plans = [{ horizontal: 2, pages: 1 }, { horizontal: .7, pages: 1 }, { horizontal: .1, pages: 3 }]
  const visited: number[] = []
  const bound = minimumScorePlanBound(plans, plan => plan.horizontal, plan => {
    visited.push(plan.horizontal)
    return plan.pages
  })
  expect(bound).toBe(Math.min(...plans.map(plan => plan.horizontal + scorePageCost(plan.pages))))
  expect(visited).toEqual([.1, .7])
})
