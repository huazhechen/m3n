import type { ScoreLineCandidate } from './line-breaking.js'
import type { singlePageProof } from './single-page-neighbors.js'
import type { prepareScoreRowSearch } from './row-planning.js'

type Geometry = ReturnType<typeof singlePageProof>
type Row = ReturnType<Geometry['at']>
type State = { end: number; y: number; squares: number; count: number; prior?: State }

/** Supplemental proposals only. At a fixed count and last interval, future
 * adjacent distances depend only on that row. Retain the Pareto frontier
 * of baseline height and squared crowding. The original seeds and moves are
 * independent: dominance here says nothing about final layout quality.
 * Ending width, non-adjacent collisions, row variation and vertical cost
 * are always evaluated by the regular complete-plan solver. */
export function pageFrontierPlans(graph: readonly (readonly ScoreLineCandidate[])[], geometry: Geometry,
  budget: { maximum: number; rowAt: ReturnType<typeof prepareScoreRowSearch>['rowAt'] },
  minimumCore: number, gap: number, lower = geometry) {
  const n = graph.length
  const maxRows = Math.min(n, Math.floor((geometry.limit + gap) / (minimumCore + gap)))
  if (!(maxRows > 0) || budget.maximum < 0) return []
  // Relax the suffix twice. Its core height and crowding minima can
  // come from different paths. A suffix of k rows has to fit the remaining
  // space and pay at most (prefix count + k) * budget² in squared loss.
  const bounded = Number.isFinite(budget.maximum)
  const allowance = bounded ? budget.maximum ** 2 : 0
  const tolerance = bounded ? 512 * Number.EPSILON * n * Math.max(1, allowance) : Infinity
  const heights: Float64Array[] = []
  const suffix: Float64Array[] = []
  const least = new Int32Array(n + 1).fill(n + 1)
  least[n] = 0
  heights[n] = new Float64Array(maxRows + 1).fill(Infinity)
  heights[n]![0] = 0
  suffix[n] = new Float64Array(maxRows + 1)
  for (let start = n - 1; start >= 0; start--) {
    const costs = suffix[start] = new Float64Array(maxRows + 1).fill(Infinity)
    const height = heights[start] = new Float64Array(maxRows + 1).fill(Infinity)
    for (const { end, density } of graph[start]!) {
      if (density > 1 || least[end]! >= maxRows) continue
      const next = suffix[end]!, loss = budget.rowAt(start, end).cramped ** 2
      const last = end === n ? lower.at(start, end) : undefined
      const extent = last ? last.bottom - last.core.top : lower.extent(start, end) + gap
      least[start] = Math.min(least[start]!, 1 + least[end]!)
      for (let k = least[end]! + 1; k <= maxRows; k++) {
        costs[k] = Math.min(costs[k]!, next[k - 1]! + loss - allowance)
        height[k] = Math.min(height[k]!, heights[end]![k - 1]! + extent)
      }
    }
    // A suffix with at least k rows cannot fit below this height.
    for (let k = maxRows - 1; k >= 0; k--) height[k] = Math.min(height[k]!, height[k + 1]!)
  }
  if (heights[0]![0]! > geometry.limit || suffix[0]![maxRows]! > tolerance) return []
  const incoming: { row: Row; states: State[] }[][] = Array.from({ length: n + 1 }, () => [])
  const result: number[][] = []
  for (let start = 0; start < n; start++) {
    if (start && !incoming[start]!.length) continue
    for (const { end, density } of graph[start]!) {
      if (density > 1 || least[end]! >= maxRows) continue
      const loss = budget.rowAt(start, end).cramped ** 2
      const layers: State[][] = []
      let row: Row | undefined
      let bound: Row | undefined
      let previousRow: Row | undefined, distance = 0
      let previousBoundRow: Row | undefined, boundDistance = 0
      const extend = (prior?: State, upper?: Row) => {
        const count = (prior?.count ?? 0) + 1
        const squares = (prior?.squares ?? 0) + loss
        const available = maxRows - count
        const costs = suffix[end]!, balance = count * allowance - squares + tolerance
        if (least[end]! > available || costs[available]! > balance) return
        // The cost bound is monotone for at most k remaining rows.
        let needed = least[end]!
        while (costs[needed]! > balance) needed++
        const existing = layers[count]
        if (lower !== geometry && existing?.length) {
          bound ??= lower.at(start, end)
          if (upper && previousBoundRow !== upper) {
            boundDistance = lower.distance(upper, bound)
            previousBoundRow = upper
          }
          const yFloor = prior ? prior.y + boundDistance : bound.first
          let lo = 0, hi = existing.length
          while (lo < hi) {
            const mid = (lo + hi) >>> 1
            if (existing[mid]!.y <= yFloor) lo = mid + 1
            else hi = mid
          }
          if (lo && existing[lo - 1]!.squares <= squares) return
        }
        row ??= geometry.at(start, end)
        // States sharing a last row also share the exact adjacent distance.
        if (upper && previousRow !== upper) {
          distance = geometry.distance(upper, row)
          previousRow = upper
        }
        const y = prior ? prior.y + distance : row.first
        if (y + (end === n ? row.bottom : row.core.bottom + gap + heights[end]![needed]!) > geometry.limit) return
        const layer = layers[count] ??= []
        // Increasing baseline, strictly decreasing squared crowding.
        let lo = 0, hi = layer.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (layer[mid]!.y < y) lo = mid + 1
          else hi = mid
        }
        if (lo && layer[lo - 1]!.squares <= squares) return
        if (layer[lo]?.y === y && layer[lo]!.squares <= squares) return
        hi = lo
        while (hi < layer.length && layer[hi]!.squares >= squares) hi++
        layer.splice(lo, hi - lo, { end, y, squares, count, prior })
      }
      if (!start) extend()
      for (const previous of incoming[start]!) for (const state of previous.states) extend(state, previous.row)
      if (!row) continue
      const states = layers.flat()
      if (end < n) {
        if (states.length) incoming[end]!.push({ row, states })
      } else for (const state of states) {
        if (state.squares > allowance * state.count + tolerance) continue
        const ends: number[] = []
        for (let link: State | undefined = state; link; link = link.prior) ends.push(link.end)
        result.push(ends.reverse())
      }
    }
    incoming[start] = []
  }
  return result
}
