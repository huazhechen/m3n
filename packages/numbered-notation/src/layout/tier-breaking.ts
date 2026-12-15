import { scoreRowCrowding, scoreRowOverflow, scoreRowVariation, scoreNumberedSpacing, type ScoreSpacingComfort } from './quality.js'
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
  originalPlan?: number[], intervalCost?: EdgeCost): number[][] {
  const original = originalPlan ?? planScoreTier(candidates, densityTarget)
  if (!original) return []
  if (!neighboringRows || !original.length) return [original]
  const plans = [original]
  const byCount = planScoreCounts(candidates, densityTarget)
  for (const count of [original.length - 1, original.length + 1]) {
    const plan = byCount.get(count)
    if (plan) plans.push(plan)
  }
  for (const [count, plan] of byCount) if (Math.abs(count - original.length) > 1) plans.push(plan)
  if (intervalCost) {
    // Minimize the sum of per-row discomfort at each fixed count. Variance,
    // overflow, ending context and pagination are evaluated on whole plans.
    for (const [count, plan] of planScoreCounts(candidates, densityTarget, undefined, intervalCost)) {
      const other = count === original.length ? original : byCount.get(count)!
      if (plan.some((end, i) => end !== other[i])) plans.push(plan)
    }
  }
  return plans
}

export function planScoreTierForCount(candidates: Graph, densityTarget: number, count: number) {
  return planScoreCounts(candidates, densityTarget, count).get(count)
}

/** One suffix DP for all reachable counts. Only backpointers survive a layer.
 * The next layer can be empty only when no longer path exists from any start. */
function planScoreCounts(candidates: Graph, densityTarget: number, requested?: number, intervalCost?: EdgeCost) {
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
  const steps: { first: number; next: Int32Array }[] = []
  let previous = new Float64Array(n + 1), current = new Float64Array(n + 1)
  let first = n, last = n
  for (let count = 1; count <= (requested ?? n); count++) {
    let begin = n
    for (let end = first; end <= last; end++) begin = Math.min(begin, firstIncoming[end]!)
    if (begin >= last) break
    const next = new Int32Array(last - begin)
    current.fill(Infinity, begin, last)
    let final = -1
    for (let start = last - 1; start >= begin; start--) {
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

export type ScoreRowMetrics = { available?: number; gap?: number; gaps: readonly number[]; density: number }

/** Cache exact full-width rows within one geometry graph. This avoids building
 * entire placed scores just to get the horizontal bound for every row count. */
export function prepareScoreRowSearch(size: number, comfort: Required<ScoreSpacingComfort>,
  measure: (start: number, end: number) => ScoreRowMetrics) {
  const rows = new Map<number, { gap?: number; cramped: number; expanded: number; overflow: number }>()
  const rowAt = (start: number, end: number) => {
    const key = start * (size + 1) + end
    let row = rows.get(key)
    if (!row) {
      const { gap, gaps, density, available = 0 } = measure(start, end)
      const cost = scoreNumberedSpacing(gaps, comfort.reference, comfort.tight, [], comfort, available * (1 - density))
      row = { gap, cramped: cost.spacingCrampedCost, expanded: cost.spacingExpandedCost, overflow: scoreRowOverflow(density) }
      rows.set(key, row)
    }
    return row
  }
  return {
    intervalCost(start: number, edge: ScoreLineCandidate) {
      const row = rowAt(start, edge.end)
      // Keep the additive proposal objective. RMS requires the whole plan.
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
