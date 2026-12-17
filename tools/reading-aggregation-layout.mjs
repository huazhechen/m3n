import { analyzeM3N } from '@m3n/notation'
import { scoreReadingLayout, scoreHorizontalComfort, withScoreWidthCandidatePolicy, chooseBestWidth, describeScoreWidthSearch } from '@m3n/numbered-notation/layout'
import { compareSpacingAggregation } from './lib/spacing-aggregation.mjs'
import { createReadingObjectiveMeasurer } from './reading-objective-measurement.mjs'
export { initialize } from './numbered-spacing-layout.mjs'

/** Compare both objectives on the same full-width geometry. */
export async function search(source, _audit, _prune, mode, notation) {
  const started = performance.now(), analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid score source')
  const score = analysis.score, reading = scoreReadingLayout(mode === 'compact')
  const measure = await createReadingObjectiveMeasurer(score, notation, reading, { neighboringRows: false })
  const intervalCandidates = [], rowCandidates = [], trials = []
  const { minimum, maximum, step } = reading.widthRange
  for (let width = minimum; width <= maximum; width += step) {
    const { candidate, lines } = await measure(width)
    const costs = withScoreWidthCandidatePolicy(reading, () => compareSpacingAggregation(lines, scoreHorizontalComfort(notation)))
    if (Math.abs(costs.row.spacingCost - candidate.spacingCost) > 1e-10) throw new Error('Full-width audit differs from production row scoring')
    const legacy = { ...candidate, ...costs.interval, totalCost: candidate.totalCost - candidate.spacingCost + costs.interval.spacingCost }
    intervalCandidates.push(legacy)
    rowCandidates.push(candidate)
    trials.push({ width, pages: candidate.pageCount, rows: candidate.rows, intervalCost: legacy.totalCost, rowCost: candidate.totalCost,
      crampedDelta: candidate.spacingCrampedCost - legacy.spacingCrampedCost, expandedDelta: candidate.spacingExpandedCost - legacy.spacingExpandedCost })
  }
  const describe = candidates => {
    const best = chooseBestWidth(candidates, reading.pageCostWeight)
    return { best, diagnostics: describeScoreWidthSearch({ candidates, best, searchStats: { skippedWidths: [] } }, reading.pageCostWeight) }
  }
  const interval = describe(intervalCandidates), row = describe(rowCandidates), best = row.best, original = interval.best
  const originalWinnerRowCost = trials.find(trial => trial.width === original.width).rowCost
  return { ...best, pages: best.pageCount, searchMs: performance.now() - started, diagnostics: row.diagnostics, candidates: rowCandidates,
    aggregation: { intervalWinner: interval.diagnostics.winner, rowWinner: row.diagnostics.winner, originalWinnerRowCost, trials,
      rowObjectiveGain: originalWinnerRowCost + interval.diagnostics.winner.costs.pages - row.diagnostics.winner.combinedCost,
      changedWidth: original.width !== best.width, changedPages: original.pageCount !== best.pageCount,
      note: 'Same full-width geometry; changed comfort sample weights only. Audit timings include both objectives and metadata.' } }
}
