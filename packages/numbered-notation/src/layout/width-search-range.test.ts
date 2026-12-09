import { describe, expect, it } from 'vitest'
import { scoreReadingLayout } from './policy.js'
import { exactScoreWidthPolicy, selectBestWidth, type WidthMeasurement } from './width-search.mjs'

describe.each([false, true])('reader width grid, compact=%s', compact => {
  const { widthRange } = scoreReadingLayout(compact)
  const widths = Array.from({ length: (widthRange.maximum - widthRange.minimum) / widthRange.step + 1 }, (_, i) => widthRange.minimum + i * widthRange.step)
  const winner = widthRange.maximum - widthRange.step
  const measure = (width: number): WidthMeasurement => ({ width, rows: 4, pageCount: 1, totalCost: width === winner ? 50 : 100, outside: [], overlaps: [] })

  it.each([undefined, 8, 64])('covers the selected grid with prepared row count %s', async rowCount => {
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
