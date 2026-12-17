import { compareWidthMeasurements, isSafeWidthMeasurement, type WidthMeasurement, type WidthSearchResult } from './width-search.mjs'
import { scorePageCost } from './quality.js'

/** Cost evidence is scalar and notation-independent. A pruned search proves
 * its winner, but does not generally prove the true second-best width. */
export function describeScoreWidthSearch(result: WidthSearchResult, pageCostWeight = 1) {
  const ranked = result.candidates.filter(isSafeWidthMeasurement)
    .sort((a, b) => compareWidthMeasurements(a, b, pageCostWeight))
  const describe = (candidate: WidthMeasurement) => ({
    width: candidate.width, pages: candidate.pageCount, rows: candidate.rows, minimumSpacing: candidate.minimumSpacing,
    rhythmicSpacing: {
      meanIntervalGap: candidate.meanRhythmicGap, meanRowGap: candidate.meanRowRhythmicGap,
      rowGapStandardDeviation: candidate.rowRhythmicGapStandardDeviation, relativeRowVariance: candidate.spacingMeanUnevenCost,
    },
    costs: {
      font: candidate.fontSizeCost ?? 0, cramped: candidate.spacingCrampedCost ?? 0,
      expanded: candidate.spacingExpandedCost ?? 0, uneven: candidate.spacingUnevenCost ?? 0,
      voltaSplit: candidate.voltaSplitCost ?? 0, vertical: candidate.verticalCost ?? 0, turn: candidate.pageTurnCost ?? 0, bottomWhitespace: candidate.bottomWhitespaceCost ?? 0,
      overflow: candidate.overflowCost ?? 0, pages: scorePageCost(candidate.pageCount, pageCostWeight),
    },
    layoutCost: candidate.totalCost,
    combinedCost: candidate.totalCost + scorePageCost(candidate.pageCount, pageCostWeight),
  })
  const winner = ranked[0] ? describe(ranked[0]) : undefined
  const measuredAlternative = ranked[1] ? describe(ranked[1]) : undefined
  const allWidthsAttempted = result.searchStats.skippedWidths.length === 0
  const failures = result.candidates.filter(candidate => candidate.error).length
  return {
    winner, measuredAlternative, allWidthsAttempted, failures,
    alternativeIsExact: allWidthsAttempted && failures === 0,
    costGap: winner && measuredAlternative ? measuredAlternative.combinedCost - winner.combinedCost : undefined,
    costDelta: winner && measuredAlternative ? Object.fromEntries(Object.keys(winner.costs).map(key => {
      const cost = key as keyof typeof winner.costs
      return [cost, winner.costs[cost] - measuredAlternative.costs[cost]]
    })) : undefined,
  }
}
