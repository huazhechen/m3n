import type { ScoreBlockPosition, ScorePageBlock } from './geometry.js'
import type { ScoreVerticalSpacing } from './policy.js'
import { scoreNonFinalPageWhitespace } from './quality.js'

type Placement = { positions: ScoreBlockPosition[]; heights: number[]; bottomWhitespaceCost: number }
type Span = { first: number; end: number; limit: number; turn: number }

/** Every two-page cut has one limiting span. The common gap uses the
 * original binary grid; a tied minimum still needs the full traversal's
 * limit insertion order. */
export function fitTwoScorePages(blocks: readonly ScorePageBlock[], minimum: Placement, maximumGap: number,
  vertical: ScoreVerticalSpacing, height: number, margin: number,
  bottom: (first: number, end: number, gap: number) => number,
  visualCost: (first: number, end: number, gap: number) => number) {
  const firstRow = blocks.findIndex(block => block.core)
  if (firstRow < 0 || !blocks.some(block => block.pageTurnBefore !== undefined)
    || blocks.slice(firstRow).some(block => !block.core || block.atRowGap || (block.gapBefore ?? 0) < 0)) return
  const latest = minimum.positions.findIndex(position => position.page === 1)
  const last = blocks.length, capacity = height - margin + 1e-6
  const links = Math.max(1, last - firstRow - 2)
  let winner: { starts: number[]; gap: number; cost: number } | undefined, tied = false
  for (let cut = latest; cut > firstRow; cut--) {
    const lowerSuffix = bottom(cut, last, vertical.minimum) - capacity
    if (!(lowerSuffix <= 0)) break
    const turn = blocks[cut]!.pageTurnBefore ?? 0
    if (turn > (winner?.cost ?? Infinity)) continue
    const lowerPrefix = bottom(0, cut, vertical.minimum) - capacity
    if (!(lowerPrefix <= 0)) continue
    const limit = (first: number, end: number, low: number, high: number) => {
      const upper = bottom(first, end, high) - capacity
      return upper <= 0 ? high : fitScorePageGap(vertical, high, low, upper,
        gap => bottom(first, end, gap) - capacity, end - first >= 4)
    }
    const gap = lowerPrefix > lowerSuffix
      ? limit(cut, last, lowerSuffix, limit(0, cut, lowerPrefix, maximumGap))
      : limit(0, cut, lowerPrefix, limit(cut, last, lowerSuffix, maximumGap))
    const whitespace = scoreNonFinalPageWhitespace(bottom(0, cut, gap), height, margin)
    if (whitespace + turn > (winner?.cost ?? Infinity)) continue
    const prefixCost = whitespace + visualCost(0, cut, gap) / links + turn
    if (prefixCost > (winner?.cost ?? Infinity)) continue
    const cost = prefixCost + visualCost(cut, last, gap) / links
    if (cost < (winner?.cost ?? Infinity)) {
      winner = { starts: [0, cut], gap, cost }
      tied = false
    } else if (winner && winner.cost === cost) tied = true
  }
  return tied ? undefined : winner
}

/** For a fixed row plan, keep the minimum page count and shared gap.
 * Each partition's largest feasible gap is the minimum of its page limits.
 * Solve the additive shortest path at each distinct limit, requiring a
 * limiting page on the path. No page partitions need to be sampled. */
export function chooseScorePageTurns(blocks: readonly ScorePageBlock[], minimum: Placement, maximumGap: number,
  vertical: ScoreVerticalSpacing, height: number, margin: number,
  bottom: (first: number, end: number, gap: number) => number, accelerate = false,
  visualCost: (first: number, end: number, gap: number) => number = () => 0) {
  const pages = minimum.heights.length, count = blocks.length
  const firstRow = blocks.findIndex(block => block.core)
  if (pages < 2 || firstRow < 0 || !blocks.some(block => block.pageTurnBefore !== undefined)) return
  // Headers stay with the first row. Visual costs are evaluated per page span.
  if (blocks.slice(firstRow).some(block => !block.core)) return
  const links = count - firstRow - pages
  const latest = minimum.positions.flatMap((pos, i) => i && pos.page !== minimum.positions[i - 1]!.page ? [i] : [])
  const layers: Span[][] = []
  const gaps = new Set<number>()
  let ends = [count]
  for (let page = pages - 1; page >= 0; page--) {
    const spans: Span[] = []
    const starts = new Set<number>()
    const earliest = page ? firstRow + page : 0
    for (const end of ends) {
      // Greedy minimum-gap pagination gives an upper bound on every break.
      for (let first = page ? Math.min(end - 1, latest[page - 1]!) : 0; first >= earliest; first--) {
        const capacity = height - margin + 1e-6
        const minimumBottom = bottom(first, end, vertical.minimum)
        if (!(minimumBottom <= capacity)) break
        let limit = maximumGap
        const maximumBottom = bottom(first, end, limit)
        if (!(maximumBottom <= capacity)) {
          limit = fitScorePageGap(vertical, maximumGap, minimumBottom - capacity, maximumBottom - capacity,
            gap => bottom(first, end, gap) - capacity, accelerate && end - first >= 4)
        }
        gaps.add(limit)
        spans.push({ first, end, limit, turn: first ? blocks[first]!.pageTurnBefore ?? 0 : 0 })
        starts.add(first)
      }
    }
    if (!spans.length) return
    layers[page] = spans
    ends = [...starts]
  }
  type Path = { cost: number; starts: number[] }
  let winner: (Path & { gap: number }) | undefined
  if (pages === 2) {
    // A cut determines both spans. Visit cuts in the same order as the DP
    // (limiting gap insertion order, then last-page span order).
    const prefixes = new Map(layers[0]!.map(span => [span.end, span]))
    const byGap = new Map<number, Span[]>()
    for (const suffix of layers[1]!) {
      const prefix = prefixes.get(suffix.first)
      if (!prefix) continue
      const gap = Math.min(prefix.limit, suffix.limit)
      const group = byGap.get(gap)
      if (group) group.push(suffix)
      else byGap.set(gap, [suffix])
    }
    for (const gap of gaps) {
      for (const suffix of byGap.get(gap) ?? []) {
        if (suffix.turn >= (winner?.cost ?? Infinity)) continue
        const prefix = prefixes.get(suffix.first)!
        const whitespace = scoreNonFinalPageWhitespace(bottom(0, prefix.end, gap), height, margin)
        if (whitespace + suffix.turn >= (winner?.cost ?? Infinity)) continue
        const prefixCost = whitespace + visualCost(0, prefix.end, gap) / Math.max(1, links) + suffix.turn
        if (prefixCost >= (winner?.cost ?? Infinity)) continue
        const cost = prefixCost + visualCost(suffix.first, count, gap) / Math.max(1, links)
        if (cost < (winner?.cost ?? Infinity)) winner = { cost, starts: [0, suffix.first], gap }
      }
    }
    return winner
  }
  for (const gap of gaps) {
    let paths = new Map<number, Path>([[0, { cost: 0, starts: [] }]])
    for (const layer of layers) {
      const next = new Map<number, Path>()
      for (const span of layer) {
        if (span.limit < gap) continue
        let tail: number | undefined
        for (const limited of [0, 1]) {
          const prev = paths.get(span.first * 2 + limited)
          if (!prev) continue
          const key = span.end * 2 + (limited || Number(span.limit === gap))
          tail ??= span.end === count ? 0 : scoreNonFinalPageWhitespace(bottom(span.first, span.end, gap), height, margin)
          const cost = prev.cost + tail + span.turn + visualCost(span.first, span.end, gap) / Math.max(1, links)
          if (cost < (next.get(key)?.cost ?? Infinity))
            next.set(key, { cost, starts: [...prev.starts, span.first] })
        }
      }
      paths = next
    }
    const best = paths.get(count * 2 + 1)
    if (best && (!winner || best.cost < winner.cost)) winner = { ...best, gap }
  }
  return winner
}

/** Negative or zero residual means the placement fits. Interpolation only
 * tightens the bracket. Replay the original binary grid for identical gaps. */
export function fitScorePageGap(vertical: ScoreVerticalSpacing, upper: number, left: number, right: number,
  residual: (gap: number) => number, accelerate: boolean, checkBudget?: (gap: number) => void) {
  let low = vertical.minimum, high = vertical.maximum
  let feasible = low, infeasible = upper
  if (accelerate) {
    const resolution = (high - low) / 2 ** 26
    let lastGap: number | undefined, previousGap: number | undefined, lastValue = 0, previousValue = 0
    for (let probe = 0; probe < 4 && infeasible - feasible > resolution * 2; probe++) {
      const estimate = feasible + (infeasible - feasible) * -left / (right - left)
      if (!Number.isFinite(estimate)) break
      const gap = Math.max(feasible + resolution, Math.min(infeasible - resolution, estimate))
      let value: number
      try { value = residual(gap) }
      catch { break } // Extra probes must never prevent the original fit.
      previousGap = lastGap; previousValue = lastValue; lastGap = gap; lastValue = value
      if (value <= 0) { feasible = gap; left = value }
      else { infeasible = gap; right = value; checkBudget?.(gap) }
    }
    // Only pay for another probe when a binary-grid midpoint still falls
    // inside the unknown bracket.
    let knownLow = low, knownHigh = high, unresolved = false
    for (let iteration = 0; iteration < 24; iteration++) {
      const middle = (knownLow + knownHigh) / 2
      if (middle <= feasible) knownLow = middle
      else if (middle >= infeasible) knownHigh = middle
      else { unresolved = true; break }
    }
    if (unresolved && lastGap !== undefined && previousGap !== undefined) {
      const estimate = lastGap - lastValue * (lastGap - previousGap) / (lastValue - previousValue)
      const gridStep = (high - low) / 2 ** 24
      if (Number.isFinite(estimate) && estimate > feasible && estimate < infeasible) {
        let value: number | undefined
        try { value = residual(estimate) } catch { /* Continue with the original grid. */ }
        if (value !== undefined) {
          if (value <= 0) feasible = estimate
          else { infeasible = estimate; checkBudget?.(estimate) }
          const across = estimate + (value <= 0 ? gridStep : -gridStep)
          if (across > feasible && across < infeasible) {
            let acrossValue: number | undefined
            try { acrossValue = residual(across) } catch { /* Continue with the original grid. */ }
            if (acrossValue !== undefined) {
              if (acrossValue <= 0) feasible = across
              else { infeasible = across; checkBudget?.(across) }
            }
          }
        }
      }
    }
  }
  for (let iteration = 0; iteration < 24; iteration++) {
    const middle = (low + high) / 2
    if (middle <= feasible || middle < infeasible && residual(middle) <= 0) low = middle
    else { high = middle; checkBudget?.(middle) }
  }
  return low
}
