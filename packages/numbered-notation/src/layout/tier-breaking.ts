import type { ScoreLineCandidate } from './line-breaking.js'

/** Exact shortest path for one horizontal tier. Every row uses the same cost;
 * no musical geometry is approximated. */
export function planScoreTier(candidates: readonly (readonly ScoreLineCandidate[])[],
  densityTarget: number): number[] | undefined {
  const cost = Array<number>(candidates.length + 1).fill(Infinity)
  const next = Array<number>(candidates.length).fill(-1)
  cost[candidates.length] = 0
  for (let start = candidates.length - 1; start >= 0; start--) for (const row of candidates[start]!) {
    const slack = Math.max(0, 1 - row.density)
    const deficit = Math.max(0, 1 - row.density / densityTarget)
    const value = slack * slack + deficit * deficit + (row.penalty ?? 0) + 100 * Math.max(0, row.density - 1) ** 2 + cost[row.end]!
    if (value < cost[start]! - 1e-12 || Number.isFinite(value) && Math.abs(value - cost[start]!) <= 1e-12 && row.end > next[start]!) {
      cost[start] = value; next[start] = row.end
    }
  }
  if (!Number.isFinite(cost[0])) return undefined
  const ends: number[] = []
  for (let start = 0; start < candidates.length;) { start = next[start]!; ends.push(start) }
  return ends
}

/** Preserve the original proposal, then add the exact tier-objective optimum
 * at one fewer/more row. The graph, hard breaks and physical curves are unchanged.
 * A shared count DP only visits feasible suffix counts up to original + 1. */
export function planScoreTierCandidates(candidates: readonly (readonly ScoreLineCandidate[])[], densityTarget: number, neighboringRows = true, originalPlan?: number[]): number[][] {
  const original = originalPlan ?? planScoreTier(candidates, densityTarget)
  if (!original) return []
  if (!neighboringRows || !original.length) return [original]
  return [original, ...planScoreCounts(candidates, densityTarget, [original.length - 1, original.length + 1])]
}

export function planScoreTierForCount(candidates: readonly (readonly ScoreLineCandidate[])[], densityTarget: number, count: number) {
  return planScoreCounts(candidates, densityTarget, [count])[0]
}

function planScoreCounts(candidates: readonly (readonly ScoreLineCandidate[])[], densityTarget: number, requestedCounts: number[]) {
  const n = candidates.length, maximumCount = Math.min(n, Math.max(...requestedCounts))
  const minimum = new Float64Array(n + 1).fill(Infinity), maximum = new Int32Array(n + 1).fill(-1)
  minimum[n] = maximum[n] = 0
  const rows = candidates.map(peers => peers.map(row => {
    const slack = Math.max(0, 1 - row.density), deficit = Math.max(0, 1 - row.density / densityTarget)
    return { end: row.end, cost: slack * slack + deficit * deficit + (row.penalty ?? 0) + 100 * Math.max(0, row.density - 1) ** 2 }
  }))
  for (let start = n - 1; start >= 0; start--) for (const row of rows[start]!) if (maximum[row.end]! >= 0) {
    minimum[start] = Math.min(minimum[start]!, minimum[row.end]! + 1)
    maximum[start] = Math.max(maximum[start]!, maximum[row.end]! + 1)
  }
  const counts = requestedCounts.filter(count => count > 0 && count >= minimum[0]! && count <= maximum[0]!)
  if (!counts.length) return []
  const costs = Array.from({ length: maximumCount + 1 }, () => new Float64Array(n + 1).fill(Infinity))
  const next = Array.from({ length: maximumCount + 1 }, () => new Int32Array(n).fill(-1))
  costs[0]![n] = 0
  for (let count = 1; count <= maximumCount; count++) for (let start = n - 1; start >= 0; start--) {
    if (count < minimum[start]! || count > maximum[start]!) continue
    for (const row of rows[start]!) {
      const value = row.cost + costs[count - 1]![row.end]!
      if (value < costs[count]![start]! - 1e-12 || Number.isFinite(value) && Math.abs(value - costs[count]![start]!) <= 1e-12 && row.end > next[count]![start]!) {
        costs[count]![start] = value; next[count]![start] = row.end
      }
    }
  }
  const plans: number[][] = []
  for (const count of counts) if (Number.isFinite(costs[count]![0])) {
    const ends: number[] = []
    for (let start = 0, remaining = count; start < n; remaining--) { start = next[remaining]![start]!; ends.push(start) }
    plans.push(ends)
  }
  return plans
}
/** The widest candidate is also the relaxed occupancy fallback. */
export const scoreTierDensityTarget = (spacing: number, tiers: readonly number[]): number => spacing === tiers.at(-1) ? .5 : 2/3
