import { analyzeM3N } from '@m3n/notation'
import { PreparedNumberedNotationScore, NumberedLayoutTask, NumberedTextMeasurementCache } from '@m3n/numbered-notation'
import { prepareStaffMeasurementTask } from '@m3n/score-renderer/staff'
import { measureStaffWidth } from '@m3n/score-renderer/staff-measurement'
import { scoreReadingLayout, scoreHorizontalComfort, withScoreWidthCandidatePolicy, selectScoreSpacingTrial, chooseBestWidth, describeScoreWidthSearch } from '@m3n/numbered-notation/layout'
import { compareSpacingAggregation } from './lib/spacing-aggregation.mjs'
export { initialize } from './numbered-spacing-layout.mjs'

/** Enumerate both rules independently; old-objective pruning must not discard
 * a rule before the alternate objective can evaluate the same geometry. */
export async function search(source, _audit, _prune, mode, notation) {
  const started = performance.now(), analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid score source')
  const score = analysis.score, reading = scoreReadingLayout(mode === 'compact')
  const settings = { systemCjk: true, spacingTiers: reading.spacingTiers[notation] }
  const staffTask = notation === 'staff' ? await prepareStaffMeasurementTask(score, settings) : undefined
  const numberedSettings = { layoutTask: new NumberedLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache() }
  const intervalCandidates = [], rowCandidates = [], trials = []
  const { minimum, maximum, step } = reading.widthRange
  for (let width = minimum; width <= maximum; width += step) {
    const widthTrials = []
    for (const tier of settings.spacingTiers) {
      const options = { ...settings, spacingTiers: [tier] }
      let candidate, lines
      if (notation === 'staff') {
        let prepared
        candidate = await measureStaffWidth(score, width, options, undefined, { task: staffTask, candidatePolicy: reading, onPrepared: value => { prepared = value } })
        lines = withScoreWidthCandidatePolicy(reading, () => prepared.layoutInfo().lines)
      } else {
        const prepared = withScoreWidthCandidatePolicy(reading, () => new PreparedNumberedNotationScore(score, { ...numberedSettings, ...options, width, pageMargin: 0 }))
        candidate = { ...prepared.quality, width, pageCount: prepared.pageCount, rows: prepared.systemCount, spacingTier: tier, outside: [], overlaps: [] }
        lines = prepared.layoutInfo().lines
      }
      const costs = withScoreWidthCandidatePolicy(reading, () => compareSpacingAggregation(lines, scoreHorizontalComfort(notation)))
      if (Math.abs(costs.interval.spacingCost - candidate.spacingCost) > 1e-10) throw new Error('Full-width audit differs from production scoring')
      const alternate = { ...candidate, ...costs.row, totalCost: candidate.totalCost - candidate.spacingCost + costs.row.spacingCost }
      const trial = { interval: candidate, row: alternate }
      widthTrials.push(trial)
      trials.push({ width, tier, pages: candidate.pageCount, rows: candidate.rows, intervalCost: candidate.totalCost, rowCost: alternate.totalCost,
        crampedDelta: alternate.spacingCrampedCost - candidate.spacingCrampedCost, expandedDelta: alternate.spacingExpandedCost - candidate.spacingExpandedCost })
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
  const interval = describe(intervalCandidates), row = describe(rowCandidates), best = interval.best
  const originalWinnerRowCost = trials.find(trial => trial.width === best.width && trial.tier.noteGap === best.spacingTier.noteGap && trial.tier.lyricGap === best.spacingTier.lyricGap).rowCost
  return { ...best, pages: best.pageCount, searchMs: performance.now() - started, diagnostics: interval.diagnostics, candidates: intervalCandidates,
    aggregation: { rowWinner: row.diagnostics.winner, originalWinnerRowCost, trials,
      rowObjectiveGain: originalWinnerRowCost + interval.diagnostics.winner.costs.pages - row.diagnostics.winner.combinedCost,
      changedWidth: best.width !== row.best.width, changedPages: best.pageCount !== row.best.pageCount,
      changedTier: JSON.stringify(best.spacingTier) !== JSON.stringify(row.best.spacingTier),
      note: 'Same full-width geometry; changed comfort sample weights only. Audit timings include both forced tiers and metadata.' } }
}
