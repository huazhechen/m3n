import { describe, expect, it } from 'vitest'
import { scoreNumberedFontCost, scorePageCost } from './quality.js'
import { withScoreWidthCandidatePolicy, scoreWidthPolicyState } from './width-candidate-policy.js'
import { scoreHorizontalComfort, scoreReadingLayout } from './policy.js'
import { exactScoreWidthPolicy, selectBestWidth, type WidthMeasurement } from './width-search.mjs'

describe.each([false, true])('reader width grid, compact=%s', compact => {
  const { widthRange } = scoreReadingLayout(compact)
  const widths = Array.from({ length: (widthRange.maximum - widthRange.minimum) / widthRange.step + 1 }, (_, i) => widthRange.minimum + i * widthRange.step)
  const winner = widthRange.maximum - widthRange.step
  const measure = (width: number): WidthMeasurement => ({ width, rows: 4, pageCount: 1, totalCost: width === winner ? 50 : 100, outside: [], overlaps: [] })

  it.each([undefined, 8, 16, 64])('covers the selected grid with prepared row count %s', async rowCount => {
    const measured: number[] = [], prepared: number[] = [], disposed: number[] = []
    const run = (width: number) => { measured.push(width); return measure(width) }
    const result = await selectBestWidth(run, {
      widthRange, prune: true, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: rowCount === undefined ? undefined : width => {
        prepared.push(width)
        return { rowCount, lowerBound: () => 0, complete: () => run(width), dispose: () => { disposed.push(width) } }
      },
    })
    expect(result.best.width).toBe(winner)
    expect(measured.toSorted((a, b) => a - b)).toEqual(widths)
    expect(new Set(measured).size).toBe(widths.length)
    expect(disposed.toSorted((a, b) => a - b)).toEqual(prepared.toSorted((a, b) => a - b))
    expect(result.searchStats.widthRange).toEqual(widthRange)
  })

  it('retains the exact candidate when optional preparation fails', async () => {
    const visited: number[] = []
    const result = await selectBestWidth(width => { visited.push(width); return measure(width) }, {
      widthRange, prune: true, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: width => {
        if (width === winner) throw new Error('Unavailable preflight')
        return { rowCount: 64, lowerBound: () => 0, complete: () => measure(width) }
      },
    })
    expect(result.best.width).toBe(winner)
    expect(visited).toEqual([winner])
  })
})

it.each([
  { minimum: 540, maximum: 640, step: 0 },
  { minimum: 640, maximum: 540, step: 10 },
  { minimum: 530, maximum: 640, step: 10 },
  { minimum: 540, maximum: 730, step: 10 },
  { minimum: 540, maximum: 645, step: 10 },
  { minimum: 540, maximum: 640, step: NaN },
])('rejects invalid width ranges before measurement: %j', async widthRange => {
  let calls = 0
  await expect(selectBestWidth(() => { calls++; throw new Error('Unexpected measurement') }, { widthRange })).rejects.toThrow('Invalid score width search range')
  expect(calls).toBe(0)
})

// The narrower two-page choice wins at weight 1; the single page wins at 2.
// Exercise eager, pilot and prepared search, including overlapping async tasks.
it.each([undefined, 8, 16, 64])('keeps weighted bounds and ranking consistent with exhaustive search, rows=%s', async rowCount => {
  const run = async (pageCostWeight: number, prune: boolean) => {
    const measure = async (width: number, policy?: Parameters<typeof withScoreWidthCandidatePolicy>[0]): Promise<WidthMeasurement> => {
      await Promise.resolve()
      return withScoreWidthCandidatePolicy(policy, () => {
        expect(scorePageCost(2)).toBeCloseTo(pageCostWeight)
        return { width, rows: 8, pageCount: width === 540 ? 2 : 1,
          totalCost: width === 540 ? 0 : width === 600 ? 1.5 : 4, outside: [], overlaps: [] }
      })
    }
    return selectBestWidth(measure, {
      pageCostWeight, prune, widthRange: { minimum: 540, maximum: 640, step: 10 }, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: rowCount === undefined ? undefined : (_width, policy) => {
        expect(policy?.pageCostWeight ?? 1).toBe(pageCostWeight)
        return { rowCount, lowerBound: () => 0, complete: completionPolicy => measure(_width, completionPolicy) }
      },
    })
  }
  await Promise.all([1, 2].map(async weight => {
    const exhaustive = await run(weight, false), pruned = await run(weight, true)
    expect(pruned.best).toEqual(exhaustive.best)
    expect(pruned.best.width).toBe(weight === 1 ? 540 : 600)
  }))
  expect(scoreWidthPolicyState()).toBe(exactScoreWidthPolicy)
})

it.each([-1, NaN, Infinity])('rejects invalid page weights before measurement: %s', async pageCostWeight => {
  await expect(selectBestWidth(() => { throw new Error('Unexpected measurement') }, { pageCostWeight }))
    .rejects.toThrow('Invalid score page cost weight')
})

it.each([undefined, 8, 16, 64])('keeps shared font scoring, scoped comfort and pruning equal to exhaustive search, rows=%s', async rowCount => {
  await Promise.all([false, true].map(async compact => {
    const { widthRange, pageCostWeight, fontCostRange } = scoreReadingLayout(compact)
    const run = (prune: boolean) => selectBestWidth(async (width, policy) => {
      await Promise.resolve()
      return withScoreWidthCandidatePolicy(policy, () => {
        expect(scoreHorizontalComfort().minimum).toBe(12)
        return { width, rows: 8, pageCount: 1, outside: [], overlaps: [],
        totalCost: scoreNumberedFontCost(width) + (width === 540 ? .2 : width === 600 ? 0 : 2) } })
    }, { widthRange, pageCostWeight, fontCostRange, prune, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: rowCount === undefined ? undefined : (width, policy) => ({ rowCount,
        lowerBound: () => scoreNumberedFontCost(width, policy?.fontCostRange),
        complete: async completionPolicy => {
          await Promise.resolve()
          return withScoreWidthCandidatePolicy(completionPolicy, () => {
            expect(scoreHorizontalComfort().minimum).toBe(12)
            return { width, rows: 8, pageCount: 1, outside: [], overlaps: [],
            totalCost: scoreNumberedFontCost(width) + (width === 540 ? .2 : width === 600 ? 0 : 2) } })
        },
      }),
    })
    const exact = await run(false), pruned = await run(true)
    expect(pruned.best).toEqual(exact.best)
    expect(pruned.best.width).toBe(600)
  }))
  expect(scoreWidthPolicyState()).toBe(exactScoreWidthPolicy)
})

it.each([{ minimum: 540, maximum: 540 }, { minimum: 640, maximum: 540 }, { minimum: NaN, maximum: 640 }])(
  'rejects invalid font normalization ranges: %j', async fontCostRange => {
    await expect(selectBestWidth(() => { throw new Error('Unexpected measurement') }, { fontCostRange }))
      .rejects.toThrow('Invalid score font cost range')
  },
)

it.each([.5, 1.1, 1.5, 2, NaN])('uses pilot occupancy %s for order alone, preserving narrower ties', async load => {
  const visited: number[] = []
  const run = (width: number): WidthMeasurement => {
    visited.push(width)
    return { width, rows: 14, pageCount: 1, totalCost: 10, outside: [], overlaps: [] }
  }
  const result = await selectBestWidth(run, {
    widthRange: { minimum: 540, maximum: 720, step: 10 }, prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: width => ({ rowCount: 14, pilotOccupancy: () => load, lowerBound: () => 0, complete: () => run(width) }),
  })
  expect(result.best.width).toBe(540)
  expect(visited.toSorted((a, b) => a - b)).toEqual(Array.from({ length: 19 }, (_, i) => 540 + i * 10))
  if (load === 1.5) expect(visited[0]).toBe(720)
  if (load === .5 || Number.isNaN(load)) expect(visited[0]).toBe(540)
})

describe('complete paged reader', () => {
  const options = { ...scoreReadingLayout(true), prune: true, candidatePolicy: exactScoreWidthPolicy }
  const candidate = (width: number): WidthMeasurement => ({
    width, rows: 24, pageCount: 2, totalCost: 1 + Math.abs(width - 620) / 100, outside: [], overlaps: [],
  })

  it.each([540, 580, 640, 720])('retains the distant optimum at %i across losing neighbors', async target => {
    const visits: number[] = []
    const result = await selectBestWidth(width => {
      visits.push(width)
      return { ...candidate(width), totalCost: width === target ? 0 : 3 }
    }, options)
    expect(result.best.width).toBe(target)
    expect(visits).toHaveLength(19)
    expect(new Set(visits).size).toBe(visits.length)
  })

  it('only publishes complete measurements and returns the measured winner', async () => {
    const measurements = new Set<WidthMeasurement>()
    const published: WidthMeasurement[] = []
    const run = async () => selectBestWidth(width => {
      const value = candidate(width)
      measurements.add(value)
      return value
    }, { ...options, onBest: value => published.push(value) })
    const first = await run(), second = await run()
    expect(first.best.width).toBe(620)
    expect(second.best.width).toBe(620)
    expect(published.at(-1)).toBe(second.best)
    for (const value of published) expect([...measurements]).toContainEqual(value)
  })

  it('propagates cancellation before visiting another width', async () => {
    const controller = new AbortController()
    let count = 0
    await expect(selectBestWidth(width => {
      count++
      controller.abort()
      return candidate(width)
    }, { ...options, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(count).toBe(1)
  })
})
