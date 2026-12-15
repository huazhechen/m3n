import type { ScoreWidthCandidateBound } from './width-candidate-policy.js'
import { scorePageCost } from './quality.js'
import { scoreNumbersEqual } from './row-geometry-cache.js'

/** Ranking is shared by both adapters: combined paper and physical spacing cost,
 * then the looser minimum spacing. Width-level font cost is constant here.
 */
export type ScoreSpacingTrial = { pages: number; cost: number; spacing: number }

export function compareScoreSpacingTrials(a: ScoreSpacingTrial, b: ScoreSpacingTrial): number {
  const aCost = a.cost + scorePageCost(a.pages), bCost = b.cost + scorePageCost(b.pages)
  if (!scoreNumbersEqual(aCost, bCost)) return aCost < bCost ? -1 : 1
  return b.spacing - a.spacing
}


/** Priority affects work only. Adapters retain the original index for their
 * final reduction, whose roundoff-aware comparison is order-sensitive. */
function orderedBounds<T>(trials: readonly T[], lowerCost: (trial: T, index: number) => number) {
  return trials.map((trial, index) => ({ trial, index, lower: lowerCost(trial, index) }))
    .sort((a, b) => a.lower - b.lower || a.index - b.index)
}

export function orderScoreSpacingTrials<T>(trials: readonly T[], lowerCost: (trial: T, index: number) => number): { trial: T; index: number }[] {
  return orderedBounds(trials, lowerCost)
}

/** Vertical cost is nonnegative. The first prefix whose paper plus horizontal
 * cost loses cannot become a winning complete trial by adding more rows. */
export function scoreSpacingTrialPageCeiling(cost: number, spacing: number, incumbent: ScoreSpacingTrial | undefined, maximum: number, reorderedTrials = 1): number | undefined {
  if (!incumbent || !Number.isFinite(incumbent.pages) || !Number.isFinite(incumbent.cost)) return undefined
  // Near-equality is not transitive. A reordered incumbent may differ from
  // the original reduction by a chain of ties; leave more than that chain's
  // roundoff budget before rejecting a plan. Final ranking stays unchanged.
  const margin = reorderedTrials > 1 ? 256 * Number.EPSILON * reorderedTrials
    * Math.max(1, Math.abs(cost), Math.abs(incumbent.cost), scorePageCost(incumbent.pages), scorePageCost(maximum)) : 0
  for (let pages = 1; pages <= maximum; pages++)
    if (compareScoreSpacingTrials({ pages, cost: cost - margin, spacing }, incumbent) >= 0) return pages - 1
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
  // Leave room for the different addition order of tier and width costs.
  // This only weakens pruning; final width ranking remains unchanged.
  const lowerCost = totalCost - 256 * Number.EPSILON * scale
  for (let pages = 1; pages <= maximum; pages++)
    if (!scoreWidthCandidateCanWin(width, lowerCost, pages, bound)) return pages - 1
  return undefined
}

/** Combine independent exact bounds for a tier. Undefined leaves that bound open. */
export function scoreTierPageCeiling(options: {
  paged: boolean
  width: number
  tierCost: number
  totalCost: number
  spacing: number
  maximum: number
  incumbent?: ScoreSpacingTrial
  widthBound?: ScoreWidthCandidateBound
  reorderedTrials: number
}): number | undefined {
  const { paged, width, tierCost, totalCost, spacing, maximum, incumbent, widthBound, reorderedTrials } = options
  // A continuous canvas always has one page with no paper cost.
  if (!paged) return scoreSpacingTrialPageCeiling(tierCost, spacing, incumbent, 1, reorderedTrials) === 0 ? 0 : undefined
  const local = scoreSpacingTrialPageCeiling(tierCost, spacing, incumbent, maximum, reorderedTrials)
  const global = scoreWidthCandidatePageCeiling(width, totalCost, maximum, widthBound)
  return local === undefined ? global : global === undefined ? local : Math.min(local, global)
}

/** Preserve the original tier order when near-equal costs make ties order-sensitive. */
export function selectScoreSpacingTrial<T>(trials: readonly (T | undefined)[], describe: (trial: T, index: number) => ScoreSpacingTrial) {
  let selected: { trial: T; ranking: ScoreSpacingTrial } | undefined
  for (const [index, trial] of trials.entries()) {
    if (trial === undefined) continue
    const ranking = describe(trial, index)
    if (!selected || compareScoreSpacingTrials(ranking, selected.ranking) < 0) selected = { trial, ranking }
  }
  return selected
}

export function scoreTierProofCost(widthCost: number, incumbentCost: number, reorderedTrials: number): number {
  const limit = Math.min(widthCost, incumbentCost)
  return Number.isFinite(limit) ? limit + 256 * Number.EPSILON * reorderedTrials * Math.max(1, Math.abs(limit)) : limit
}

/** Paper cost is nonnegative. Once the cheapest remaining horizontal
 * proposal reaches the current minimum, further page proofs cannot lower it. */
export function minimumScorePlanBound<T>(plans: readonly T[], horizontal: (plan: T, index: number) => number,
  pageFloor: (plan: T) => number) {
  let bound = Infinity
  for (const { trial, lower } of orderedBounds(plans, horizontal)) {
    if (lower >= bound) break
    bound = Math.min(bound, lower + scorePageCost(pageFloor(trial)))
  }
  return bound
}
