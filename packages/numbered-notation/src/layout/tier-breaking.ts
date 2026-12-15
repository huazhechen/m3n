import { scoreWidthCandidatePageCeiling } from './spacing-trials.js'
import { scoreWidthPolicyState } from './width-candidate-policy.js'
import { scoreNumberedFontCost, scoreRowCrowding, scoreRowOverflow, scoreRowVariation, scoreRowDiscomfort, type ScoreSpacingComfort } from './quality.js'
import type { ScoreLineCandidate } from './line-breaking.js'

function tierCost(row: ScoreLineCandidate, densityTarget: number) {
  const slack = Math.max(0, 1 - row.density), deficit = Math.max(0, 1 - row.density / densityTarget)
  return slack * slack + deficit * deficit + (row.penalty ?? 0) + scoreRowOverflow(row.density)
}

/** Exact shortest path for one horizontal tier. Every row uses the same cost;
 * no musical geometry is approximated. */
export function planScoreTier(candidates: readonly (readonly ScoreLineCandidate[])[],
  densityTarget: number): number[] | undefined {
  const cost = Array<number>(candidates.length + 1).fill(Infinity)
  const next = Array<number>(candidates.length).fill(-1)
  cost[candidates.length] = 0
  for (let start = candidates.length - 1; start >= 0; start--) for (const row of candidates[start]!) {
    const value = tierCost(row, densityTarget) + cost[row.end]!
    if (value < cost[start]! - 1e-12 || Number.isFinite(value) && Math.abs(value - cost[start]!) <= 1e-12 && row.end > next[start]!) {
      cost[start] = value; next[start] = row.end
    }
  }
  if (!Number.isFinite(cost[0])) return undefined
  const ends: number[] = []
  for (let start = 0; start < candidates.length;) { start = next[start]!; ends.push(start) }
  return ends
}

type Graph = readonly (readonly ScoreLineCandidate[])[]
type EdgeCost = (start: number, row: ScoreLineCandidate) => number

/** Keep the original and its two neighbors first for deterministic ties.
 * Missing edges (hard breaks, fragments, indivisible bars) stay missing. */
export function planScoreTierCandidates(candidates: Graph, densityTarget: number, neighboringRows = true,
  originalPlan?: number[], intervalCost?: EdgeCost,
  pagedMeasures?: readonly { source: { left?: string; right?: string }; continuation?: boolean; lastFragment: boolean }[], maximumRows = candidates.length): number[][] {
  const original = originalPlan ?? planScoreTier(candidates, densityTarget)
  if (!original) return []
  if (!neighboringRows || !original.length) return [original]
  const plans = tierPlans(candidates, densityTarget, original, maximumRows, intervalCost)
  if (!pagedMeasures) return plans

  // A page turn can only land on a row boundary. Offer each repeat junction
  // independently so that reaching one never forces a break at the others.
  // Existing mandatory breaks have no crossing edges and need no new search.
  const cuts: number[] = []
  let reach = 0
  for (let i = 1; i < candidates.length; i++) {
    for (const row of candidates[i - 1]!) reach = Math.max(reach, row.end)
    const prev = pagedMeasures[i - 1]!, next = pagedMeasures[i]!
    if (reach > i && prev.lastFragment && !next.continuation &&
      prev.source.right === 'rptend' && next.source.left === 'rptstart') cuts.push(i)
  }
  if (!cuts.length) return plans
  const seen = new Set(plans.map(plan => plan.join(',')))
  for (const cut of cuts) {
    const graph = candidates.map((rows, start) => start >= cut ? rows : rows.filter(row => row.end <= cut))
    const best = planScoreTier(graph, densityTarget)
    if (!best) continue
    for (const plan of tierPlans(graph, densityTarget, best, maximumRows, intervalCost)) {
      const key = plan.join(',')
      if (!seen.has(key)) {
        seen.add(key)
        plans.push(plan)
      }
    }
  }
  return plans
}

function tierPlans(candidates: Graph, densityTarget: number, original: number[], maximumRows: number, intervalCost?: EdgeCost) {
  const plans = [original]
  const byCount = planScoreCounts(candidates, densityTarget, undefined, undefined, maximumRows)
  for (const count of [original.length - 1, original.length + 1]) {
    const plan = byCount.get(count)
    if (plan) plans.push(plan)
  }
  for (const [count, plan] of byCount) if (Math.abs(count - original.length) > 1) plans.push(plan)
  if (intervalCost) {
    // At a fixed count the root and divisor of a power mean do not
    // affect its minimizer. Higher powers propose alternatives with fewer
    // extreme rows. Only the original whole-plan costs rank the proposals.
    const representatives = [byCount]
    byCount.set(original.length, original)
    for (const power of [1, 2, 4]) {
      const cost: EdgeCost = power === 1 ? intervalCost : (start, row) => intervalCost(start, row) ** power
      const alternatives = planScoreCounts(candidates, densityTarget, undefined, cost, maximumRows)
      for (const [count, plan] of alternatives) {
        if (!representatives.some(group => {
          const prior = group.get(count)
          return prior && plan.every((end, i) => end === prior[i])
        })) plans.push(plan)
      }
      representatives.push(alternatives)
    }
  }
  return plans
}

export function planScoreTierForCount(candidates: Graph, densityTarget: number, count: number) {
  return planScoreCounts(candidates, densityTarget, count).get(count)
}

/** One suffix DP for all reachable counts. Only backpointers survive a layer.
 * The next layer can be empty only when no longer path exists from any start. */
function planScoreCounts(candidates: Graph, densityTarget: number, requested?: number, intervalCost?: EdgeCost, maximumRows = candidates.length) {
  const n = candidates.length
  const plans = new Map<number, number[]>()
  if (requested !== undefined && (requested < 1 || requested > n)) return plans
  // A suffix starting before the earliest predecessor of the previous
  // layer cannot reach it. Restrict storage as well as work on forced scores.
  const firstIncoming = new Int32Array(n + 1).fill(n)
  const rows = candidates.map((peers, start) => peers.map(row => {
    firstIncoming[row.end] = Math.min(firstIncoming[row.end]!, start)
    return { end: row.end, cost: intervalCost ? intervalCost(start, row) : tierCost(row, densityTarget) }
  }))
  // A suffix needs enough remaining rows to reach its start from zero.
  // Compute the furthest reachable prefix for each remaining count. This
  // relaxes holes in sparse graphs and leaves all legal paths intact.
  const limit = requested ?? Math.min(maximumRows, n)
  const reach = new Int32Array(limit + 1)
  let cursor = 0
  for (let i = 1; i <= limit; i++) {
    let end = reach[i - 1]!
    while (cursor <= reach[i - 1]! && cursor < n) {
      for (const row of rows[cursor++]!) end = Math.max(end, row.end)
    }
    reach[i] = end
  }
  const steps: { first: number; next: Int32Array }[] = []
  let previous = new Float64Array(n + 1), current = new Float64Array(n + 1)
  let first = n, last = n
  for (let count = 1; count <= limit; count++) {
    let begin = n
    for (let end = first; end <= last; end++) begin = Math.min(begin, firstIncoming[end]!)
    const stop = Math.min(last, reach[limit - count]! + 1)
    if (begin >= stop) break
    const next = new Int32Array(stop - begin)
    current.fill(Infinity, begin, stop)
    let final = -1
    for (let start = stop - 1; start >= begin; start--) {
      for (const row of rows[start]!) {
        if (row.end < first || row.end > last) continue
        const value = row.cost + previous[row.end]!
        if (value < current[start]! - 1e-12 || Number.isFinite(value) && Math.abs(value - current[start]!) <= 1e-12 && row.end > next[start - begin]!) {
          current[start] = value
          next[start - begin] = row.end
          final = Math.max(final, start)
        }
      }
    }
    if (final < 0) break
    steps.push({ first: begin, next })
    if ((requested === undefined || requested === count) && begin === 0 && Number.isFinite(current[0])) {
      const ends: number[] = []
      for (let start = 0, remaining = count; remaining > 0; remaining--) {
        const step = steps[remaining - 1]!
        start = step.next[start - step.first]!
        ends.push(start)
      }
      plans.set(count, ends)
    }
    first = begin
    last = final
    const swap = previous
    previous = current
    current = swap
  }
  return plans
}

/** The widest candidate is also the relaxed occupancy fallback. */
export const scoreTierDensityTarget = (spacing: number, tiers: readonly number[]): number => spacing === tiers.at(-1) ? .5 : 2/3

export type ScoreRowMetrics = { visualDensityCost?: number; available?: number; gap?: number; gaps: readonly number[]; density: number }

/** Cache exact full-width rows within one geometry graph. This avoids building
 * entire placed scores just to get the horizontal bound for every row count. */
export function prepareScoreRowSearch(size: number, comfort: Required<ScoreSpacingComfort>,
  measure: (start: number, end: number) => ScoreRowMetrics) {
  type Row = { gap?: number; cramped: number; expanded: number; overflow: number }
  // Rows are short ranges even on very long scores. Index by length so
  // storage tracks reachable intervals instead of the full square.
  const rows: Row[][] = Array.from({ length: size }, () => [])
  const rowAt = (start: number, end: number) => {
    let row = rows[start]![end - start]
    if (!row) {
      const { gap, gaps, density, available = 0, visualDensityCost } = measure(start, end)
      const cost = scoreRowDiscomfort({ gaps, visualDensityCost, unallocatedWidth: available * (1 - density) }, comfort)
      row = { gap, ...cost, overflow: scoreRowOverflow(density) }
      rows[start]![end - start] = row
    }
    return row
  }
  return {
    // A nonempty prefix whose clamped mean reaches the full row gap
    // takes fitEnding's full-width branch before inherited stretch matters.
    fullEnding(ends: readonly number[], first: number, index: number) {
      if (first === index) return true
      const gap = rowAt(ends[index - 1]!, ends[index]!).gap
      if (gap === undefined || gap > comfort.maximum) return false
      let count = 0, sum = 0
      for (let i = first; i < index; i++) {
        const value = rowAt(ends[i - 1] ?? 0, ends[i]!).gap
        if (value !== undefined) { sum += value; count++ }
      }
      return count > 0 && gap <= Math.max(comfort.minimum, Math.min(comfort.maximum, sum / count))
    },
    // Even with zero horizontal and vertical loss the incumbent limits the
    // paper budget. Each page can omit at most one gap. Unit moves preserve
    // row count, so unreachable counts cannot contribute neighbors either.
    maximumRows(width: number, available: number, gap: number, core = 0) {
      const pages = scoreWidthCandidatePageCeiling(width, scoreNumberedFontCost(width), size + 1, scoreWidthPolicyState().widthBound)
      if (pages === undefined || gap + core <= 0) return size
      return Math.min(size, pages * Math.floor((available + gap + 1e-5) / (gap + core)))
    },
    // All paper and vertical costs are nonnegative. Reject unaffordable
    // horizontal plans before allocating a closure and partition for each.
    neighborBudget(width: number, limit = Infinity) {
      const bound = scoreWidthPolicyState().widthBound
      const cost = Math.min(limit + 1, bound && bound.quality > 0 ? 1 / bound.quality : Infinity)
      if (!Number.isFinite(cost)) return
      const font = scoreNumberedFontCost(width)
      const maximum = cost - 1 - font + 512 * Number.EPSILON * Math.max(1, cost, font)
      return {
        rowAt, maximum, horizontal: this.horizontal,
        cost: (squares: number, expanded: number, overflow: number, count: number) => scoreRowCrowding(squares, count) + expanded / count + overflow,
        // Only add nonnegative terms. Omitting row variation and any
        // undecided suffix gives a lower bound at every prefix.
        affordable(squares: number, expanded: number, overflow: number, count: number) {
          return this.cost(squares, expanded, overflow, count) <= maximum
        },
        accepts: (ends: number[], vertical = 0) => {
          const { spacingCost, overflowCost } = this.horizontal(ends)
          return spacingCost + overflowCost + vertical <= maximum
        },
      }
    },
    intervalCost(start: number, edge: ScoreLineCandidate) {
      const row = rowAt(start, edge.end)
      // Per-row discomfort is shared across all proposal objectives.
      return row.cramped + row.expanded
    },
    horizontal(ends: readonly number[]) {
      const gaps: number[] = []
      let start = 0, crampedSquares = 0, expanded = 0, overflow = 0
      for (const end of ends) {
        const row = rowAt(start, end)
        if (row.gap !== undefined) gaps.push(row.gap)
        crampedSquares += row.cramped ** 2
        expanded += row.expanded
        overflow += row.overflow
        start = end
      }
      const count = Math.max(1, ends.length)
      const { spacingUnevenCost } = scoreRowVariation(gaps)
      return { spacingCost: spacingUnevenCost + scoreRowCrowding(crampedSquares, count) + expanded / count, overflowCost: overflow }
    },
  }
}
