import { scoreHeaderGap, scoreVerticalGapForBudget, type ScoreVerticalSpacing } from './policy.js'
import { scorePageCollision, scorePageDistance } from './page-collision.js'
import type { ScoreInk, ScorePageBlock } from './geometry.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import type { prepareScoreRowSearch } from './tier-breaking.js'

type Graph = readonly (readonly ScoreLineCandidate[])[]

type SinglePageBounds = {
  available: number; gap: number; row: (start: number, end: number) => ScorePageBlock
  headerRows?: number
  instrumentalSpacing?: ScoreVerticalSpacing
  sectionEnd?: (end: number) => boolean
  minimumCore?: number
  budget?: ReturnType<ReturnType<typeof prepareScoreRowSearch>['neighborBudget']>
  fullWidthHeaderGap?: number
}

/** A one-page proof uses only adjacent rows and the minimum gap. Cache each
 * row and pair once. Never compare abstract staff rules to positioned ink.
 * Omitting nonadjacent pairs can only relax the required height. */
export function singlePageProof(size: number, page: SinglePageBounds) {
  // Match pagination tolerance and allow for suffix addition order.
  const limit = page.available + 1e-6 + 256 * Number.EPSILON * size * Math.max(1, page.available)
  const rows = new Map<number, ReturnType<typeof prepare>>()
  function prepare(end: number, block: ScorePageBlock) {
    const geometry = block.lowerBoundGeometry
    const top = geometry?.top ?? Math.min(...(block.ink ?? []).map(p => p.top))
    const bottom = geometry?.bottom ?? Math.max(block.baseline ?? 0, ...(block.ink ?? []).map(p => p.bottom))
    const first = page.fullWidthHeaderGap === undefined ? -Infinity
      : scorePageDistance({ collision: -top, edge: -Infinity }, page.gap, -Infinity) - page.fullWidthHeaderGap
    const sorted = (ink: readonly ScoreInk[]) => [...ink].sort((a, b) => a.left - b.left)
    const resolved = block.resolvedInk ? sorted(block.ink ?? []) : []
    const core = block.core ?? { top, bottom }
    return { end, resolved: block.resolvedInk, first: Math.max(first, -core.top), bottom, core, space: geometry?.coordinateSpace,
      above: geometry ? sorted(geometry.topInk) : resolved, below: geometry ? sorted(geometry.bottomInk) : resolved,
      distances: new WeakMap<object, ReturnType<typeof scorePageCollision>>() }
  }
  type Row = ReturnType<typeof prepare>
  const at = (start: number, end: number) => {
    const key = start * (size + 1) + end
    let row = rows.get(key)
    if (!row) { row = prepare(end, page.row(start, end)); rows.set(key, row) }
    return row
  }
  function distance(upper: Row, lower: Row, gap = page.gap) {
    const core = upper.core.bottom - lower.core.top + gap
    if (upper.space !== lower.space || !upper.below.length || !lower.above.length) return core
    let pair = upper.distances.get(lower)
    if (!pair) {
      pair = scorePageCollision({ ink: upper.below }, { ink: lower.above })
      upper.distances.set(lower, pair)
    }
    return scorePageDistance(pair, gap, core)
  }
  // Ending width depends on the complete sequence since the last section
  // boundary. Reuse it only when that entire prefix matches.
  const tails = new Map<string, Row>()
  const sectionEnds = page.sectionEnd && Array.from({ length: size + 1 }, (_, i) => i > 0 && page.sectionEnd!(i))
  function tailKey(ends: readonly number[], index: number) {
    let first = index
    while (first && !sectionEnds![ends[first - 1]!]) first--
    return [ends[first - 1] ?? 0, ...ends.slice(first, index + 1)].join(',')
  }
  function fits(ends: readonly number[], horizontal = 0, maximum = Infinity) {
    // With no lyrics every music gap follows the same fitted parameter.
    // Even giving the entire remaining budget to vertical compression
    // requires at least this much spacing for both core and ink.
    let gap = page.gap
    if (page.instrumentalSpacing && ends.length > 1 && Number.isFinite(maximum)) {
      const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(maximum), Math.abs(horizontal))
      const needed = scoreVerticalGapForBudget(Math.max(0, maximum - horizontal + tolerance), page.instrumentalSpacing)
      gap = Math.max(gap, needed - 512 * Number.EPSILON * Math.max(1, Math.abs(needed)))
    }
    const capacity = limit - (page.headerRows ?? 0) * (scoreHeaderGap(gap) - scoreHeaderGap(page.gap))
    let previous: Row | undefined, baseline = 0
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i]!
      const tail = sectionEnds?.[end] ? tails.get(tailKey(ends, i)) : undefined
      const row: Row = tail ?? at(previous?.end ?? 0, end)
      baseline = previous ? baseline + distance(previous, row, gap) : row.first
      if (baseline + row.bottom > capacity) return false
      previous = row
    }
    return true
  }
  // Distances use row identity on both sides, so replacing an optimistic
  // bound with exact ink also invalidates both adjacent pair distances.
  function resolve(ends: readonly number[], index: number, block: ScorePageBlock) {
    const end = ends[index]!, start = ends[index - 1] ?? 0
    if (sectionEnds?.[end]) {
      const key = tailKey(ends, index)
      if (!tails.has(key)) tails.set(key, prepare(end, block))
      return
    }
    const key = start * (size + 1) + end
    if (!rows.get(key)?.resolved) rows.set(key, prepare(end, block))
  }
  return { at, distance, limit, fits, resolve }
}

/** Relax the neighborhood to the complete graph. If even its lowest
 * horizontal costs or shortest height cannot fit, skip the entire count.
 * For small sets, checking individual paths avoids measuring unused rows. */
function possibleCounts(graph: Graph, page: SinglePageBounds, proof: ReturnType<typeof singlePageProof>,
  eligible: number[][], maximum: number) {
  const { budget } = page
  const { at, limit } = proof
  const possible = new Uint8Array(maximum + 1).fill(1)
  if (budget) {
    // At fixed count minimize each nonnegative sum independently.
    // Different minimizing paths can only make this test more permissive.
    const n = graph.length
    const costs = graph.map((edges, start) => edges.map(({ end }) => {
      const row = budget.rowAt(start, end)
      return { end, squares: row.cramped ** 2, expanded: row.expanded, overflow: row.overflow }
    }))
    const layer = () => new Float64Array((n + 1) * 3).fill(Infinity)
    let previous = layer(), next = layer()
    previous.fill(0, 0, 3)
    for (let count = 1; count <= maximum; count++) {
      next.fill(Infinity)
      for (let start = count - 1; start < n; start++) {
        const i = start * 3
        if (!Number.isFinite(previous[i])) continue
        for (const edge of costs[start]!) {
          const j = edge.end * 3
          next[j] = Math.min(next[j]!, previous[i]! + edge.squares)
          next[j + 1] = Math.min(next[j + 1]!, previous[i + 1]! + edge.expanded)
          next[j + 2] = Math.min(next[j + 2]!, previous[i + 2]! + edge.overflow)
        }
      }
      possible[count] = Number(budget.affordable(next[n * 3]!, next[n * 3 + 1]!, next[n * 3 + 2]!, count))
      const swap = previous; previous = next; next = swap
    }
    if (!eligible.some(plan => possible[plan.length])) return possible
  }
  if (eligible.length > 12 && maximum >= 14) {
    const n = graph.length
    const edges = graph.map((group, start) => group.map(({ end }) => {
      const row = at(start, end)
      const extent = end === n ? row.bottom : row.core.bottom + page.gap
      return { end, height: extent + (start ? -row.core.top : row.first) }
    }))
    let previous = new Float64Array(n + 1).fill(Infinity), next = previous.slice()
    previous[0] = 0
    for (let count = 1; count <= maximum; count++) {
      next.fill(Infinity)
      for (let start = count - 1; start < n; start++) {
        const y = previous[start]!
        if (!Number.isFinite(y)) continue
        for (const edge of edges[start]!) next[edge.end] = Math.min(next[edge.end]!, y + edge.height)
      }
      if (next[n]! > limit) possible[count] = 0
      const swap = previous; previous = next; next = swap
    }
  }
  return possible
}

/** Enumerate exactly the union of two rounds of legal unit moves. */
export function singlePageNeighbors(graph: Graph, plans: readonly number[][], page: SinglePageBounds, proof = singlePageProof(graph.length, page)) {
  const { at, distance, limit } = proof
  type Row = ReturnType<typeof at>
  const { budget } = page
  const seen = new Set<string>()
  const encode = (plan: number[]) => graph.length < 1024
    ? String.fromCharCode(...plan) : plan.join(',')
  const neighbors: number[][] = []
  const legal = (start: number, end: number) => graph[start]?.some(edge => edge.end === end && edge.density <= 1)
  const eligible = plans.filter(plan => plan.length >= 2 &&
    plan.length * (page.minimumCore ?? 0) + (plan.length - 1) * page.gap <= limit)
  if (!eligible.length) return neighbors
  let maximum = 0
  for (const plan of eligible) {
    seen.add(encode(plan))
    maximum = Math.max(maximum, plan.length)
  }
  const possible = possibleCounts(graph, page, proof, eligible, maximum)
  // A shifted endpoint needs at most two unit moves. A suffix lower bound
  // ignores their joint budget, so even an infeasible intermediate survives.
  for (const plan of eligible) {
    if (!possible[plan.length]) continue
    const canMove = (i: number, end: number) => legal(plan[i - 1] ?? 0, end) && legal(end, plan[i + 1]!)
    if (!plan.some((end, i) => i + 1 < plan.length && (canMove(i, end - 1) || canMove(i, end + 1)))) continue
    const suffix = plan.map(() => new Map<Row, number>())
    const remaining = (row: Row, i: number): number => {
      if (i === plan.length) return row.bottom
      const cached = suffix[i]!.get(row)
      if (cached !== undefined) return cached
      let least = Infinity
      for (const edge of graph[row.end] ?? []) {
        if (Math.abs(edge.end - plan[i]!) > (i + 1 === plan.length ? 0 : 2)) continue
        const next = at(row.end, edge.end)
        least = Math.min(least, distance(row, next) + remaining(next, i + 1))
      }
      suffix[i]!.set(row, least)
      return least
    }
    // Once both moves have been spent, the unchanged suffix is forced.
    // Evaluate its exact adjacent distances once per seed. Keep graph order
    // so ties are reduced in the same order as the complete traversal.
    const original = plan.map((end, i) => at(plan[i - 1] ?? 0, end))
    const tail = new Float64Array(plan.length)
    tail[plan.length - 1] = original.at(-1)!.bottom
    for (let i = plan.length - 2; i >= 0; i--)
      tail[i] = distance(original[i]!, original[i + 1]!) + tail[i + 1]!
    const path = plan.slice()
    const emit = () => {
      const key = encode(path)
      if (seen.has(key)) return
      seen.add(key)
      if (!budget || budget.accepts(path)) neighbors.push(path.slice())
    }
    function visit(i: number, previous: Row | undefined, baseline: number, moves: number, legalFirst: boolean, squares = 0, expanded = 0, overflow = 0) {
      const start = previous?.end ?? 0
      for (const edge of graph[start] ?? []) {
        const end = edge.end, delta = end - plan[i]!, used = moves + Math.abs(delta)
        if (used > 2 || (i + 1 === plan.length && end !== graph.length)) continue
        if ((start !== (plan[i - 1] ?? 0) || delta) && edge.density > 1) continue
        const cost = budget?.rowAt(start, end)
        const sq = squares + (cost?.cramped ?? 0) ** 2
        const ex = expanded + (cost?.expanded ?? 0)
        const ov = overflow + (cost?.overflow ?? 0)
        if (budget && !budget.affordable(sq, ex, ov, plan.length)) continue
        const step = legalFirst || Boolean(delta && canMove(i, plan[i]! + Math.sign(delta)))
        const row = at(start, end)
        const y = previous ? baseline + distance(previous, row) : row.first
        if (used === 2) {
          if (!step || !legal(end, plan[i + 1]!)) continue
          const next = at(end, plan[i + 1]!)
          const rest = i + 2 < plan.length ? distance(next, original[i + 2]!) + tail[i + 2]! : next.bottom
          if (y + distance(row, next) + rest > limit) continue
          path[i] = end
          emit()
        } else {
          if (y + remaining(row, i + 1) > limit) continue
          path[i] = end
          if (i + 1 < plan.length) visit(i + 1, row, y, used, step, sq, ex, ov)
          else if (used) emit()
        }
        path[i] = plan[i]!
      }
    }
    visit(0, undefined, 0, 0, false)
  }
  return neighbors
}
