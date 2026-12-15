import { scoreNumberedFontCost, scorePageCost } from './quality.js'
import { scoreWidthPolicyState } from './width-candidate-policy.js'
import { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
import { compareScoreSpacingTrials, orderScoreSpacingTrials, scoreTierPageCeiling, scoreTierProofCost,
  scoreWidthCandidateCanWin, selectScoreSpacingTrial, type ScoreSpacingTrial } from './spacing-trials.js'

type Plan = {
  spacing: number; systemCount: number; singlePage?: boolean
  tierCost: number; totalCost: number
}
type Result = {
  pages: number
  quality: {
    spacingCost: number; overflowCost: number; verticalCost: number
    bottomWhitespaceCost: number; pageTurnCost: number; totalCost: number
  }
}

/** Evaluate promising partitions first. The incumbent bounds work only:
 * the final reduction follows proposal order to preserve roundoff ties. */
export function solveScoreTrials<P extends Plan, T extends Result>(
  plans: readonly P[], width: number, paged: boolean,
  priority: (plan: P) => number,
  complete: (plan: P, index: number, ceiling: number | undefined, maximumCost: number, bounded: boolean) => T | undefined,
  timings?: WidthTimings,
) {
  const widthBound = paged ? scoreWidthPolicyState().widthBound : undefined
  const widthCost = widthBound ? 1 / widthBound.quality - 1 : Infinity
  const font = scoreNumberedFontCost(width)
  const ordered = orderScoreSpacingTrials(plans, priority)
  const reorderedTrials = ordered.some((item, index) => item.index !== index) ? plans.length : 1
  const completed: (T | undefined)[] = []
  const describe = ({ pages, quality: q }: T, index: number): ScoreSpacingTrial => ({
    pages, spacing: plans[index]!.spacing,
    cost: q.spacingCost + q.overflowCost + q.verticalCost + q.bottomWhitespaceCost + q.pageTurnCost,
  })
  let incumbent: ScoreSpacingTrial | undefined
  for (const { trial: plan, index } of ordered) {
    let ceiling = scoreTierPageCeiling({
      paged, width, tierCost: plan.tierCost, totalCost: plan.totalCost, spacing: plan.spacing,
      maximum: plan.systemCount + 1, widthBound, reorderedTrials, incumbent,
    })
    if (ceiling === 0) continue
    if (plan.singlePage) ceiling = 1
    const maximumCost = scoreTierProofCost(widthCost,
      incumbent ? incumbent.cost + scorePageCost(incumbent.pages) + font : Infinity, reorderedTrials)
    const result = complete(plan, index, ceiling, maximumCost, Boolean(widthBound))
    if (!result) continue
    completed[index] = result
    const ranking = describe(result, index)
    if (!incumbent || compareScoreSpacingTrials(ranking, incumbent) < 0) incumbent = ranking
  }
  const winner = selectScoreSpacingTrial(completed, describe)
  if (widthBound && (!winner || !scoreWidthCandidateCanWin(width, winner.trial.quality.totalCost, winner.trial.pages, widthBound)))
    throw new WidthSearchPruned('Exact total-cost bound cannot improve the incumbent', timings)
  return winner
}
