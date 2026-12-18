import { scoreWidthPolicyState, type ScoreWidthCandidateBound } from './width-candidate-policy.js'
import { scorePageCost } from './quality.js'
import { scoreNumbersEqual } from './row-geometry-cache.js'

/** Ranking is shared by both adapters: combined paper and physical spacing cost,
 * preserving proposal order for equal cost. Width-level font cost is constant here.
 */
export type ScoreLayoutTrial = { pages: number; cost: number }

export function compareScoreLayoutTrials(a: ScoreLayoutTrial, b: ScoreLayoutTrial): number {
  const aCost = a.cost + scorePageCost(a.pages), bCost = b.cost + scorePageCost(b.pages)
  if (!scoreNumbersEqual(aCost, bCost)) return aCost < bCost ? -1 : 1
  return 0
}


/** Priority affects work only. Adapters retain the original index for their
 * final reduction, whose roundoff-aware comparison is order-sensitive. */
function orderedBounds<T>(trials: readonly T[], lowerCost: (trial: T, index: number) => number) {
  return trials.map((trial, index) => ({ trial, index, lower: lowerCost(trial, index) }))
    .sort((a, b) => a.lower - b.lower || a.index - b.index)
}

export function orderScoreLayoutTrials<T>(trials: readonly T[], lowerCost: (trial: T, index: number) => number): { trial: T; index: number }[] {
  return orderedBounds(trials, lowerCost)
}

/** Vertical cost is nonnegative. The first prefix whose paper plus horizontal
 * cost loses cannot become a winning complete trial by adding more rows. */
export function scoreLayoutTrialPageCeiling(cost: number, incumbent: ScoreLayoutTrial | undefined, maximum: number, reorderedTrials = 1): number | undefined {
  if (!incumbent || !Number.isFinite(incumbent.pages) || !Number.isFinite(incumbent.cost)) return undefined
  // Near-equality is not transitive. A reordered incumbent may differ from
  // the original reduction by a chain of ties; leave more than that chain's
  // roundoff budget before rejecting a plan. Final ranking stays unchanged.
  const margin = reorderedTrials > 1 ? 256 * Number.EPSILON * reorderedTrials
    * Math.max(1, Math.abs(cost), Math.abs(incumbent.cost), scorePageCost(incumbent.pages), scorePageCost(maximum)) : 0
  for (let pages = 1; pages <= maximum; pages++)
    if (compareScoreLayoutTrials({ pages, cost: cost - margin }, incumbent) >= 0) return pages - 1
  return undefined
}

/** Match width ranking's reciprocal and narrower-width tie order exactly. */
export function scoreWidthCandidateCanWin(width: number, totalCost: number, pages: number, bound?: ScoreWidthCandidateBound): boolean {
  if (!bound || !Number.isFinite(bound.quality)) return true
  const quality = 1 / (1 + totalCost + scorePageCost(pages))
  return quality > bound.quality || quality === bound.quality && width < bound.width
}

export function scoreWidthCandidatePageCeiling(width: number, totalCost: number, maximum: number, bound?: ScoreWidthCandidateBound): number | undefined {
  if (!bound || !Number.isFinite(bound.quality) || bound.quality <= 0) return undefined
  const scale = Math.max(1, Math.abs(totalCost), 1 / bound.quality)
  if (!Number.isFinite(scale)) return undefined
  // Leave room for the different addition order of plan and width costs.
  // This only weakens pruning; final width ranking remains unchanged.
  const lowerCost = totalCost - 256 * Number.EPSILON * scale
  for (let pages = 1; pages <= maximum; pages++)
    if (!scoreWidthCandidateCanWin(width, lowerCost, pages, bound)) return pages - 1
  return undefined
}

/** Combine independent exact bounds for a plan. Undefined leaves that bound open. */
export function scorePlanPageCeiling(options: {
  paged: boolean
  width: number
  planCost: number
  totalCost: number
  maximum: number
  incumbent?: ScoreLayoutTrial
  widthBound?: ScoreWidthCandidateBound
  reorderedTrials: number
}): number | undefined {
  const { paged, width, planCost, totalCost, maximum, incumbent, widthBound, reorderedTrials } = options
  // A continuous canvas always has one page with no paper cost.
  if (!paged) return scoreLayoutTrialPageCeiling(planCost, incumbent, 1, reorderedTrials) === 0 ? 0 : undefined
  const local = scoreLayoutTrialPageCeiling(planCost, incumbent, maximum, reorderedTrials)
  const global = scoreWidthCandidatePageCeiling(width, totalCost, maximum, widthBound)
  return local === undefined ? global : global === undefined ? local : Math.min(local, global)
}

/** Preserve the original proposal order when near-equal costs make ties order-sensitive. */
export function selectScoreLayoutTrial<T>(trials: readonly (T | undefined)[], describe: (trial: T, index: number) => ScoreLayoutTrial) {
  let selected: { trial: T; ranking: ScoreLayoutTrial } | undefined
  for (const [index, trial] of trials.entries()) {
    if (trial === undefined) continue
    const ranking = describe(trial, index)
    if (!selected || compareScoreLayoutTrials(ranking, selected.ranking) < 0) selected = { trial, ranking }
  }
  return selected
}

export function scorePlanProofCost(widthCost: number, incumbentCost: number, reorderedTrials: number): number {
  const limit = Math.min(widthCost, incumbentCost)
  return Number.isFinite(limit) ? limit + 256 * Number.EPSILON * reorderedTrials * Math.max(1, Math.abs(limit)) : limit
}

/** Paper cost is nonnegative. Once the cheapest remaining horizontal
 * proposal reaches the current minimum, further page proofs cannot lower it. */
export function minimumScorePlanBound<T>(plans: readonly T[], horizontal: (plan: T, index: number) => number,
  pageFloor: (plan: T, pageCeiling: number, maximumCost: number) => number) {
  let bound = Infinity
  for (const { trial, lower } of orderedBounds(plans, horizontal)) {
    if (lower >= bound) break
    const weight = scoreWidthPolicyState().pageCostWeight ?? 1
    const budget = bound - lower
    const scaledPages = weight > 0 ? 1 + budget * (Math.SQRT2 - 1) / weight : Infinity
    const tolerance = 64 * Number.EPSILON * Math.max(1, scaledPages * scaledPages)
    const pageCeiling = Math.floor(scaledPages * scaledPages + tolerance)
    if (pageCeiling < 1) continue
    const pages = pageFloor(trial, pageCeiling, bound)
    if (pages <= pageCeiling) bound = Math.min(bound, lower + scorePageCost(pages))
  }
  return bound
}
