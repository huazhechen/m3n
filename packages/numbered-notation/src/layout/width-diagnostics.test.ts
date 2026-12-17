import { expect, it } from 'vitest'
import { describeScoreWidthSearch } from './width-diagnostics.js'
import type { WidthMeasurement, WidthSearchResult } from './width-search.mjs'

it('reports paper-aware ranking, component differences and narrower exact ties', () => {
  const candidate = (width: number, pages: number, font: number): WidthMeasurement => ({
    width, pageCount: pages, rows: 5, totalCost: font, fontSizeCost: font,
    minimumSpacing: { noteGap: 8, lyricGap: 2 }, outside: [], overlaps: [],
  })
  const result: WidthSearchResult = { candidates: [candidate(620, 1, 1.5), candidate(600, 1, 1.5), candidate(540, 2, 0)],
    searchStats: { strategy: 'synthetic', requests: 3, verifiedWidths: 0, skippedWidths: [] } }
  expect(describeScoreWidthSearch(result, 1).winner?.width).toBe(540)
  const report = describeScoreWidthSearch(result, 2)
  expect(report.winner?.width).toBe(600)
  expect(report.measuredAlternative?.width).toBe(620)
  expect(report.costGap).toBe(0)
  expect(report.alternativeIsExact).toBe(true)
  expect(report.winner?.minimumSpacing).toEqual({ noteGap: 8, lyricGap: 2 })
  expect(report.costDelta?.font).toBe(0)
})

it('does not claim an exact runner-up when losing widths were pruned or failed', () => {
  const result: WidthSearchResult = { candidates: [{ width: 540, error: 'unavailable' }],
    searchStats: { strategy: 'synthetic', requests: 1, verifiedWidths: 0, skippedWidths: [] } }
  expect(describeScoreWidthSearch(result)).toMatchObject({ failures: 1, alternativeIsExact: false })
  result.candidates = []
  result.searchStats.skippedWidths = [560]
  expect(describeScoreWidthSearch(result)).toMatchObject({ allWidthsAttempted: false, alternativeIsExact: false })
})

it('reports raw variance separately from weighted spacing and paper costs', () => {
  const candidate: WidthMeasurement = { width: 540, pageCount: 2, rows: 2, totalCost: .5,
    spacingMeanUnevenCost: .25, spacingUnevenCost: .5, outside: [], overlaps: [] }
  const result: WidthSearchResult = { candidates: [candidate],
    searchStats: { strategy: 'synthetic', requests: 1, verifiedWidths: 0, skippedWidths: [] } }
  expect(describeScoreWidthSearch(result, 4).winner).toMatchObject({
    rhythmicSpacing: { relativeRowVariance: .25 }, costs: { uneven: .5, pages: 4 }, combinedCost: 4.5,
  })
})
