import { comfortWidthDeviation, scoreWidthVariation } from './comfort-width.js'
import { scoreWidthCandidatePageCeiling } from './layout-trials.js'
import { scoreWidthPolicyState } from './width-candidate-policy.js'
import { scoreNumberedFontCost, scoreRowCrowding, scoreRowOverflow, scoreRowDiscomfort, scoreRowVariation, scoreEndingWhitespace, type ScoreSpacingComfort } from './quality.js'
import type { ScoreLineCandidate } from './line-breaking.js'

function planCost(row: ScoreLineCandidate, densityTarget: number) {
  const slack = Math.max(0, 1 - row.density), deficit = Math.max(0, 1 - row.density / densityTarget)
  return slack * slack + deficit * deficit + (row.penalty ?? 0) + scoreRowOverflow(row.density)
}

/** Exact shortest path for one spacing graph. Every row uses the same cost;
 * no musical geometry is approximated. */
export function planScoreRows(candidates: readonly (readonly ScoreLineCandidate[])[],
  densityTarget: number): number[] | undefined {
  const cost = Array<number>(candidates.length + 1).fill(Infinity)
  const next = Array<number>(candidates.length).fill(-1)
  cost[candidates.length] = 0
  for (let start = candidates.length - 1; start >= 0; start--) for (const row of candidates[start]!) {
    const value = planCost(row, densityTarget) + cost[row.end]!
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
export function planScoreRowCandidates(candidates: Graph, densityTarget: number, neighboringRows = true,
  originalPlan?: number[], intervalCost?: EdgeCost,
  pagedMeasures?: readonly { source: { left?: string; right?: string }; continuation?: boolean; lastFragment: boolean; pageTurn?: { before: number } }[], maximumRows = candidates.length,
  balanceCost?: EdgeCost): number[][] {
  const original = originalPlan ?? planScoreRows(candidates, densityTarget)
  if (!original) return []
  if (!neighboringRows || !original.length) return [original]
  const screen = scoreWidthPolicyState().screen
  if (screen) {
    const nearby = screen.kind === 'nearby' ? screen.rows + 2 : 0
    maximumRows = Math.min(maximumRows, Math.max(original.length + 4, nearby))
  }
  const plans = rowPlans(candidates, densityTarget, original, maximumRows, intervalCost, balanceCost)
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
  const rises = new Set(pagedMeasures.flatMap((measure, i) =>
    i && !measure.continuation && measure.pageTurn && measure.pageTurn.before < (pagedMeasures[i + 1]?.pageTurn?.before ?? 0) ? [i] : []))
  if (!cuts.length && !rises.size) return plans
  const seen = new Set(plans.map(plan => plan.join(',')))
  // Where turning becomes harder, combine a roomier opening with a
  // shorter closing (or vice versa). Both sides must already break at
  // the junction, so mandatory cuts and indivisible bars remain intact.
  if (rises.size) {
    // The best prefix and suffix can come from different objectives.
    // Index only the original DP paths, never recursively splice proposals.
    const groups = new Map<number, number[][]>()
    for (const plan of plans) {
      const group = groups.get(plan.length) ?? []
      group.push(plan)
      groups.set(plan.length, group)
    }
    const encoded = new Map(plans.map(plan => {
      const key = plan.join(',')
      const offsets = [0]
      for (const end of plan) offsets.push(offsets.at(-1)! + String(end).length + 1)
      return [plan, { key, offsets }] as const
    }))
    for (const [count, shorter] of groups) {
      const longer = groups.get(count + 2)
      if (!longer || count + 1 > maximumRows) continue
      for (const short of shorter) for (const long of longer) for (let i = 0; i < count - 1; i++) {
        const cut = short[i]!
        if (long[i + 1] !== cut || !rises.has(cut)) continue
        const a = encoded.get(short)!, b = encoded.get(long)!
        const first = b.key.slice(0, b.offsets[i + 1]) + a.key.slice(a.offsets[i])
        const second = a.key.slice(0, a.offsets[i]) + b.key.slice(b.offsets[i + 1])
        if (!seen.has(first)) { seen.add(first); plans.push(long.slice(0, i + 1).concat(short.slice(i))) }
        if (!seen.has(second)) { seen.add(second); plans.push(short.slice(0, i).concat(long.slice(i + 1))) }
      }
    }
  }
  for (const cut of cuts) {
    const graph = candidates.map((rows, start) => start >= cut ? rows : rows.filter(row => row.end <= cut))
    const best = planScoreRows(graph, densityTarget)
    if (!best) continue
    for (const plan of rowPlans(graph, densityTarget, best, maximumRows, intervalCost, balanceCost)) {
      const key = plan.join(',')
      if (!seen.has(key)) {
        seen.add(key)
        plans.push(plan)
      }
    }
  }
  return plans
}

function rowPlans(candidates: Graph, densityTarget: number, original: number[], maximumRows: number, intervalCost?: EdgeCost, balanceCost?: EdgeCost) {
  const plans = [original]
  const [byCount, ...others] = planScoreCounts(candidates, densityTarget, undefined, intervalCost, maximumRows, balanceCost)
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
    for (const alternatives of others) {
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

export function planScoreRowsForCount(candidates: Graph, densityTarget: number, count: number) {
  return planScoreCounts(candidates, densityTarget, count)[0].get(count)
}

/** One suffix DP for all reachable counts. Only backpointers survive a layer.
 * The next layer can be empty only when no longer path exists from any start. */
function planScoreCounts(candidates: Graph, densityTarget: number, requested?: number, intervalCost?: EdgeCost, maximumRows = candidates.length, balanceCost?: EdgeCost) {
  const n = candidates.length
  // Every objective traverses the same legal suffixes. Share the graph,
  // reachability windows and layer allocations while keeping separate
  // floating-point sums and backpointers for each objective.
  const stride = intervalCost ? (balanceCost ? 5 : 4) : 1
  const plans: [Map<number, number[]>, ...Map<number, number[]>[]] = [new Map()]
  for (let k = 1; k < stride; k++) plans.push(new Map())
  if (requested !== undefined && (requested < 1 || requested > n)) return plans
  const firstIncoming = new Int32Array(n + 1).fill(n)
  const offsets = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i]! + candidates[i]!.length
  const ends = new Int32Array(offsets[n]!)
  const costs = new Float64Array(ends.length * stride)
  for (let start = 0; start < n; start++) {
    let index = offsets[start]!
    for (const row of candidates[start]!) {
      firstIncoming[row.end] = Math.min(firstIncoming[row.end]!, start)
      ends[index] = row.end
      const at = index++ * stride
      costs[at] = planCost(row, densityTarget)
      if (intervalCost) {
        const value = intervalCost(start, row)
        costs[at + 1] = value
        costs[at + 2] = value ** 2
        costs[at + 3] = value ** 4
        if (balanceCost) costs[at + 4] = balanceCost(start, row)
      }
    }
  }
  // A suffix needs enough remaining rows to reach its start from zero.
  // Compute the furthest reachable prefix for each remaining count. This
  // relaxes holes in sparse graphs and leaves all legal paths intact.
  const limit = requested ?? Math.min(maximumRows, n)
  const reach = new Int32Array(limit + 1)
  let cursor = 0
  for (let i = 1; i <= limit; i++) {
    let end = reach[i - 1]!
    while (cursor <= reach[i - 1]! && cursor < n) {
      for (const row of candidates[cursor++]!) end = Math.max(end, row.end)
    }
    reach[i] = end
  }
  const steps: { first: number; next: Int32Array }[] = []
  let previous = new Float64Array((n + 1) * stride), current = new Float64Array((n + 1) * stride)
  let first = n, last = n
  for (let count = 1; count <= limit; count++) {
    let begin = n
    for (let end = first; end <= last; end++) begin = Math.min(begin, firstIncoming[end]!)
    const stop = Math.min(last, reach[limit - count]! + 1)
    if (begin >= stop) break
    const next = new Int32Array((stop - begin) * stride)
    current.fill(Infinity, begin * stride, stop * stride)
    let final = -1
    for (let start = stop - 1; start >= begin; start--) {
      for (let j = offsets[start]!; j < offsets[start + 1]!; j++) {
        const end = ends[j]!
        if (end < first || end > last) continue
        for (let k = 0; k < stride; k++) {
          const i = start * stride + k, pointer = i - begin * stride
          const value = costs[j * stride + k]! + previous[end * stride + k]!
          if (value < current[i]! - 1e-12 || Number.isFinite(value) && Math.abs(value - current[i]!) <= 1e-12 && end > next[pointer]!) {
            current[i] = value
            next[pointer] = end
            final = Math.max(final, start)
          }
        }
      }
    }
    if (final < 0) break
    steps.push({ first: begin, next })
    if ((requested === undefined || requested === count) && begin === 0) {
      for (let k = 0; k < stride; k++) {
        if (!Number.isFinite(current[k])) continue
        const path: number[] = []
        for (let start = 0, remaining = count; remaining > 0; remaining--) {
          const step = steps[remaining - 1]!
          start = step.next[(start - step.first) * stride + k]!
          path.push(start)
        }
        plans[k]!.set(count, path)
      }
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

export type ScoreRowMetrics = { comfortWidth?: number; visualDensityCost?: number; available?: number; gap?: number; gaps: readonly number[]; density: number; endingProbe?: () => number | undefined }

/** Cache exact full-width rows within one geometry graph. This avoids building
 * entire placed scores just to get the horizontal bound for every row count. */
export function prepareScoreRowSearch(size: number, comfort: Required<ScoreSpacingComfort>,
  measure: (start: number, end: number) => ScoreRowMetrics) {
  type Row = {
    deviation: number; gap?: number; cramped: number; expanded: number; overflow: number
    endingExpanded: number
    endingProbe?: () => number | undefined
  }
  // Rows are short ranges even on very long scores. Index by length so
  // storage tracks reachable intervals instead of the full square.
  const rows: Row[][] = Array.from({ length: size }, () => [])
  const rowAt = (start: number, end: number) => {
    let row = rows[start]![end - start]
    if (!row) {
      const { comfortWidth, gap, gaps, density, available = 0, visualDensityCost, endingProbe } = measure(start, end)
      const cost = scoreRowDiscomfort({ gaps, visualDensityCost, unallocatedWidth: available * (1 - density) }, comfort)
      row = { gap, endingExpanded: gaps.length ? cost.expanded : 0,
        endingProbe: gaps.length ? endingProbe : undefined, deviation: comfortWidthDeviation(comfortWidth, available), ...cost, overflow: scoreRowOverflow(density) }
      rows[start]![end - start] = row
    }
    return row
  }
  return {
    rowAt,
    // A nonempty prefix whose clamped mean reaches the full row gap
    // takes fitEnding's full-width branch before inherited stretch matters.
    fullEnding(ends: readonly number[], first: number, index: number) {
      if (first === index) return true
      const tail = rowAt(ends[index - 1]!, ends[index]!)
      if (tail.gap === undefined) return false
      let sum = 0, squares = 0, expanded = 0
      const gaps: number[] = []
      for (let i = first; i < index; i++) {
        const row = rowAt(ends[i - 1] ?? 0, ends[i]!)
        if (row.gap !== undefined) { sum += row.gap; gaps.push(row.gap) }
        squares += row.cramped ** 2
        expanded += row.endingExpanded
      }
      if (!gaps.length) return false
      const reference = Math.max(comfort.minimum, Math.min(comfort.maximum, sum / gaps.length))
      if (tail.gap <= reference) return true
      if (!tail.endingProbe) return false
      const midGap = tail.endingProbe()
      if (midGap === undefined || midGap < reference) return false

      gaps.push(tail.gap)
      const count = index - first + 1
      const full = scoreRowCrowding(squares + tail.cramped ** 2, count) + (expanded + tail.endingExpanded) / count
        + scoreRowVariation(gaps).spacingUnevenCost
      const short = scoreEndingWhitespace(0, 1) + scoreRowCrowding(squares, count) + expanded / count
      // If the first midpoint reaches the target, every narrower probe
      // pays the fixed alignment cost. Compare against the cheapest tail.
      return full < short - 1e-10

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
    neighborBudget(width: number, limit: number | (() => number) = Infinity) {
      const bound = scoreWidthPolicyState().widthBound
      const currentCost = () => Math.min((typeof limit === 'function' ? limit() : limit) + 1,
        bound && bound.quality > 0 ? 1 / bound.quality : Infinity)
      if (typeof limit !== 'function' && !Number.isFinite(currentCost())) return
      const font = scoreNumberedFontCost(width)
      return {
        rowAt, horizontal: this.horizontal,
        get maximum() {
          const cost = currentCost()
          return cost - 1 - font + 512 * Number.EPSILON * Math.max(1, cost, font)
        },
        cost: (squares: number, expanded: number, overflow: number, count: number) => scoreRowCrowding(squares, count) + expanded / count + overflow,
        // Only add nonnegative terms. Omitting row variation and any
        // undecided suffix gives a lower bound at every prefix.
        affordable(squares: number, expanded: number, overflow: number, count: number) {
          return this.cost(squares, expanded, overflow, count) <= this.maximum
        },
        accepts(ends: number[], vertical = 0) {
          const { spacingCost, overflowCost } = this.horizontal(ends)
          return spacingCost + overflowCost + vertical <= this.maximum
        },
      }
    },
    intervalCost(start: number, edge: ScoreLineCandidate) {
      const row = rowAt(start, edge.end)
      // Per-row discomfort is shared across all proposal objectives.
      return row.cramped + row.expanded
    },
    // Inside the comfort band, discomfort alone ties every partition.
    // Propose a balanced path per count without excluding any legal edge.
    // Only whole-plan variation determines the actual uniformity score.
    balanceCost(start: number, edge: ScoreLineCandidate) {
      const row = rowAt(start, edge.end)
      const deviation = row.gap === undefined ? 0 : row.gap / comfort.reference - 1
      return row.cramped + row.expanded + deviation ** 2 + row.overflow
    },
    horizontal(ends: readonly number[]) {
      const deviations: number[] = []
      let start = 0, crampedSquares = 0, expanded = 0, overflow = 0
      for (const end of ends) {
        const row = rowAt(start, end)
        deviations.push(row.deviation)
        crampedSquares += row.cramped ** 2
        expanded += row.expanded
        overflow += row.overflow
        start = end
      }
      const count = Math.max(1, ends.length)
      const spacingUnevenCost = scoreWidthVariation(deviations)
      return { spacingCost: spacingUnevenCost + scoreRowCrowding(crampedSquares, count) + expanded / count, overflowCost: overflow }
    },
  }
}
