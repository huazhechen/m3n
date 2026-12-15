import { analyzeM3N } from '@m3n/notation'
import { scoreReadingLayout, scoreHorizontalComfort, withScoreWidthCandidatePolicy, selectScoreSpacingTrial, chooseBestWidth, describeScoreWidthSearch } from '@m3n/numbered-notation/layout'
import { compareSpacingAggregation } from './lib/spacing-aggregation.mjs'
import { createReadingObjectiveMeasurer } from './reading-objective-measurement.mjs'
export { initialize } from './numbered-spacing-layout.mjs'

/** Enumerate both rules independently; old-objective pruning must not discard
 * a rule before the alternate objective can evaluate the same geometry. */
export async function search(source, _audit, _prune, mode, notation) {
  const started = performance.now(), analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid score source')
  const score = analysis.score, reading = scoreReadingLayout(mode === 'compact')
  const settings = { systemCjk: false, spacingTiers: reading.spacingTiers[notation] }
  const measure = await createReadingObjectiveMeasurer(score, notation, reading, { neighboringRows: false })
  const intervalCandidates = [], rowCandidates = [], trials = []
  const { minimum, maximum, step } = reading.widthRange
  for (let width = minimum; width <= maximum; width += step) {
    const widthTrials = []
    for (const tier of settings.spacingTiers) {
      const { candidate, lines } = await measure(width, tier)
      const costs = withScoreWidthCandidatePolicy(reading, () => compareSpacingAggregation(lines, scoreHorizontalComfort(notation)))
      if (Math.abs(costs.row.spacingCost - candidate.spacingCost) > 1e-10) throw new Error('Full-width audit differs from production row scoring')
      const legacy = { ...candidate, ...costs.interval, totalCost: candidate.totalCost - candidate.spacingCost + costs.interval.spacingCost }
      const trial = { interval: legacy, row: candidate }
      widthTrials.push(trial)
      trials.push({ width, tier, pages: candidate.pageCount, rows: candidate.rows, intervalCost: legacy.totalCost, rowCost: candidate.totalCost,
        crampedDelta: candidate.spacingCrampedCost - legacy.spacingCrampedCost, expandedDelta: candidate.spacingExpandedCost - legacy.spacingExpandedCost })
    }
    for (const [key, candidates] of [['interval', intervalCandidates], ['row', rowCandidates]]) {
      const selected = withScoreWidthCandidatePolicy(reading, () => selectScoreSpacingTrial(widthTrials, trial => ({ pages: trial[key].pageCount, cost: trial[key].totalCost, spacing: trial[key].spacingTier.noteGap }))).trial[key]
      candidates.push(selected)
    }
  }
  const describe = candidates => {
    const best = chooseBestWidth(candidates, reading.pageCostWeight)
    return { best, diagnostics: describeScoreWidthSearch({ candidates, best, searchStats: { skippedWidths: [] } }, reading.pageCostWeight) }
  }
  const interval = describe(intervalCandidates), row = describe(rowCandidates), best = row.best, original = interval.best
  const originalWinnerRowCost = trials.find(trial => trial.width === original.width && trial.tier.noteGap === original.spacingTier.noteGap && trial.tier.lyricGap === original.spacingTier.lyricGap).rowCost
  return { ...best, pages: best.pageCount, searchMs: performance.now() - started, diagnostics: row.diagnostics, candidates: rowCandidates,
    aggregation: { intervalWinner: interval.diagnostics.winner, rowWinner: row.diagnostics.winner, originalWinnerRowCost, trials,
      rowObjectiveGain: originalWinnerRowCost + interval.diagnostics.winner.costs.pages - row.diagnostics.winner.combinedCost,
      changedWidth: original.width !== best.width, changedPages: original.pageCount !== best.pageCount,
      changedTier: JSON.stringify(original.spacingTier) !== JSON.stringify(best.spacingTier),
      note: 'Same full-width geometry; changed comfort sample weights only. Audit timings include both forced tiers and metadata.' } }
}
