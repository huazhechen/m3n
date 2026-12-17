import { scoreNumberedFontCost, scorePageCost } from './quality.js'
import { scoreWidthPolicyState } from './width-candidate-policy.js'
import { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
import { compareScoreLayoutTrials, orderScoreLayoutTrials, scorePlanPageCeiling, scorePlanProofCost,
  scoreWidthCandidateCanWin, selectScoreLayoutTrial, type ScoreLayoutTrial } from './layout-trials.js'

type Plan = {
  systemCount: number; singlePage?: boolean
  planCost: number; totalCost: number
}
type Result = {
  pages: number
  quality: {
    spacingCost: number; voltaSplitCost: number; overflowCost: number; verticalCost: number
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
  expand?: (index: number, maximum: () => number, offer: (plan: P) => void) => void,
) {
  const { widthBound, screen } = paged ? scoreWidthPolicyState() : {}
  const widthCost = widthBound ? 1 / widthBound.quality - 1 : Infinity
  const font = scoreNumberedFontCost(width)
  // Without an incumbent, try to establish the paper budget early.
  // Prefer saving a row over a unit of horizontal loss for tall scores.
  // This affects scheduling only, never the cost or tie order.
  const shortest = paged && !widthBound && expand
    ? plans.reduce((n, plan) => Math.min(n, plan.systemCount), Infinity) : 0
  const ordered = orderScoreLayoutTrials(plans, shortest > 8
    ? plan => priority(plan) + (plan.systemCount - shortest) : priority)
  // Each seed can move at most two of its boundaries by one unit.
  // Reserve roundoff room for the entire tree, including unvisited leaves.
  const reorderedTrials = expand
    ? plans.reduce((count, plan) => count + (1 + 2 * plan.systemCount) ** 2, 0)
    : ordered.some((item, index) => item.index !== index) ? plans.length : 1
  const completed: (T | undefined)[] = []
  const describe = ({ pages, quality: q }: T): ScoreLayoutTrial => ({
    pages,
    cost: q.spacingCost + q.voltaSplitCost + q.overflowCost + q.verticalCost + q.bottomWhitespaceCost + q.pageTurnCost,
  })
  let incumbent: ScoreLayoutTrial | undefined
  let maximumCost = scorePlanProofCost(widthCost, Infinity, reorderedTrials)
  const maximum = () => maximumCost
  const evaluate = (plan: P, index: number) => {
    let ceiling = scorePlanPageCeiling({
      paged, width, planCost: plan.planCost, totalCost: plan.totalCost,
      maximum: plan.systemCount + 1, widthBound, reorderedTrials, incumbent,
    })
    if (ceiling === 0) return
    if (plan.singlePage) ceiling = 1
    const result = complete(plan, index, ceiling, maximum(), Boolean(widthBound))
    if (!result) return
    const ranking = describe(result)
    if (!incumbent || compareScoreLayoutTrials(ranking, incumbent) < 0) {
      incumbent = ranking
      maximumCost = scorePlanProofCost(widthCost, ranking.cost + scorePageCost(ranking.pages) + font, reorderedTrials)
    }
    return result
  }
  // Screen by horizontal cost before paying for positioning and pagination.
  // The winning width is always solved again without either filter.
  if (screen?.kind === 'representatives') {
    const leading = new Map<number, P>()
    for (const plan of plans) {
      const prior = leading.get(plan.systemCount)
      if (!prior || plan.planCost < prior.planCost) leading.set(plan.systemCount, plan)
    }
    // The first width has no cost ceiling. Establish one with a short
    // list balanced between horizontal loss and additional rows. These
    // priorities only nominate seeds and never enter the layout score.
    const limit = shortest >= 16 && screen.wideRange ? 1
      : screen.longScore || shortest >= 10 ? 3 : Infinity
    if (leading.size > limit) {
      const ranked = [...leading.values()].sort((a, b) =>
        a.planCost - b.planCost + .05 * (a.systemCount - b.systemCount))
      for (const plan of ranked.slice(limit)) leading.delete(plan.systemCount)
    }
    for (const { trial, index } of ordered)
      if (leading.get(trial.systemCount) === trial) completed[index] = evaluate(trial, index)
  } else if (screen) {
    const tried = new Map<number, number>()
    const target = screen.rows * screen.width / width
    const minimum = plans.reduce((n, plan) => Math.min(n, plan.systemCount), Infinity)
    for (const { trial, index } of ordered) {
      const count = trial.systemCount
      if (count !== minimum && Math.abs(count - screen.rows) > 2 && Math.abs(count - target) > 2) continue
      if (screen.perCount) {
        const n = tried.get(count) ?? 0
        if (n >= (count === screen.rows ? Math.max(2, screen.perCount) : screen.perCount)) continue
        tried.set(count, n + 1)
      }
      completed[index] = evaluate(trial, index)
    }
  } else {
    for (const { trial, index } of ordered) completed[index] = evaluate(trial, index)
  }
  // Stream single-page alternatives only after the seeds have taught the
  // proof their positioned rows. Restore each seed's original tie order.
  const expandedResults: T[][] = plans.map(() => [])
  const protect = screen?.kind === 'representatives' && screen.protectSinglePage
    && plans.some(plan => plan.systemCount < 14)
  for (const { index: i } of ordered) {
    if (screen && !(protect
      && (!incumbent || incumbent.pages > 1) && widthCost >= scorePageCost(2))) continue
    expand?.(i, maximum, plan => {
      const result = evaluate(plan, i)
      if (result) expandedResults[i]!.push(result)
    })
  }
  // Scheduling can try promising seeds first to tighten the bound. Restore
  // proposal order before the final reduction so floating-point ties remain
  // identical to the complete traversal.
  const results: (T | undefined)[] = []
  for (let i = 0; i < plans.length; i++) {
    results.push(completed[i])
    for (const result of expandedResults[i]!) results.push(result)
  }
  const winner = selectScoreLayoutTrial(results, describe)
  if (widthBound && (!winner || !scoreWidthCandidateCanWin(width, winner.trial.quality.totalCost, winner.trial.pages, widthBound)))
    throw new WidthSearchPruned('Exact total-cost bound cannot improve the incumbent', timings)
  return winner
}

/** The optional global preflight needs a bound over deferred alternatives
 * too. Evaluate only their horizontal losses, without completing a layout. */
export function minimumScoreTrialBound<P extends Plan>(plans: readonly P[], seedBound: number,
  expand: (plan: P, maximum: () => number, offer: (candidate: P) => void) => void) {
  let best = seedBound
  const maximum = () => best
  const offer = (candidate: P) => { best = Math.min(best, candidate.totalCost) }
  for (const plan of plans) expand(plan, maximum, offer)
  return best
}
