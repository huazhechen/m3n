import { scoreVerticalGapForBudget, type ScoreVerticalSpacing } from './policy.js'
import { scorePageCollision, scorePageDistance } from './page-collision.js'
import type { ScoreInk, ScorePageBlock } from './geometry.js'
import type { ScoreLineCandidate } from './line-breaking.js'

type Graph = readonly (readonly ScoreLineCandidate[])[]

type SinglePageBounds = {
  available: number; gap: number; row: (start: number, end: number) => ScorePageBlock
  instrumentalSpacing?: ScoreVerticalSpacing
  sectionEnd?: (end: number) => boolean
  minimumCore?: number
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
      distances: new WeakMap<object, number>() }
  }
  type Row = ReturnType<typeof prepare>
  const at = (start: number, end: number) => {
    const key = start * (size + 1) + end
    let row = rows.get(key)
    if (!row) { row = prepare(end, page.row(start, end)); rows.set(key, row) }
    return row
  }
  function distance(upper: Row, lower: Row) {
    const cached = upper.distances.get(lower)
    if (cached !== undefined) return cached
    let value = upper.core.bottom - lower.core.top + page.gap
    if (upper.space === lower.space && upper.below.length && lower.above.length)
      value = scorePageDistance(scorePageCollision({ ink: upper.below }, { ink: lower.above }), page.gap, value)
    upper.distances.set(lower, value)
    return value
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
    // requires at least this much core spacing. Keep collisions at minimum.
    let gap = page.gap
    if (page.instrumentalSpacing && ends.length > 1 && Number.isFinite(maximum)) {
      const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(maximum), Math.abs(horizontal))
      const needed = scoreVerticalGapForBudget(Math.max(0, maximum - horizontal + tolerance), page.instrumentalSpacing)
      gap = Math.max(gap, needed - 512 * Number.EPSILON * Math.max(1, Math.abs(needed)))
    }
    let previous: Row | undefined, baseline = 0
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i]!
      const tail = sectionEnds?.[end] ? tails.get(tailKey(ends, i)) : undefined
      const row: Row = tail ?? at(previous?.end ?? 0, end)
      baseline = previous ? baseline + Math.max(distance(previous, row), previous.core.bottom - row.core.top + gap) : row.first
      if (baseline + row.bottom > limit) return false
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

/** Enumerate exactly the union of two rounds of legal unit moves. */
export function singlePageNeighbors(graph: Graph, plans: readonly number[][], page: SinglePageBounds, proof = singlePageProof(graph.length, page)) {
  const { at, distance, limit } = proof
  type Row = ReturnType<typeof at>
  const seen = new Set<string>()
  const neighbors: number[][] = []
  const legal = (start: number, end: number) => graph[start]?.some(edge => edge.end === end && edge.density <= 1)
  const eligible = plans.filter(plan => plan.length >= 2 &&
    plan.length * (page.minimumCore ?? 0) + (plan.length - 1) * page.gap <= limit)
  for (const plan of eligible) seen.add(plan.join(','))
  // A shifted endpoint needs at most two unit moves. A suffix lower bound
  // ignores their joint budget, so even an infeasible intermediate survives.
  for (const plan of eligible) {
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
    const path: number[] = []
    function visit(i: number, previous: Row | undefined, baseline: number, moves: number) {
      const start = previous?.end ?? 0
      for (const edge of graph[start] ?? []) {
        const end = edge.end, used = moves + Math.abs(end - plan[i]!)
        if (used > 2 || (i + 1 === plan.length && end !== graph.length)) continue
        if ((start !== (plan[i - 1] ?? 0) || end !== plan[i]) && edge.density > 1) continue
        const row = at(start, end)
        const y = previous ? baseline + distance(previous, row) : row.first
        if (y + remaining(row, i + 1) > limit) continue
        path[i] = end
        if (i + 1 < plan.length) visit(i + 1, row, y, used)
        else if (used) {
          const key = path.join(',')
          if (seen.has(key)) continue
          // At least one legal first move must lead to a two-move path.
          if (used === 2 && !path.some((value, j) => {
            if (value === plan[j]) return false
            const step = plan[j]! + Math.sign(value - plan[j]!)
            return canMove(j, step)
          })) continue
          seen.add(key)
          neighbors.push(path.slice())
        }
      }
    }
    visit(0, undefined, 0, 0)
  }
  return neighbors
}
