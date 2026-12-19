import type { ScoreInk } from './geometry.js'
import { scoreLayoutConfig } from '../score-layout-config.js'

const fullSpanExtrema = new WeakMap<readonly ScoreInk[], { top: number; bottom: number; finite: boolean }>()

/** Maximum vertical separation of horizontally intersecting ink. Both inputs
 * are sorted by left edge. Only the highest upper bottom and the lowest
 * lower top at each horizontal position can constrain placement. */
export function sortedScoreInkSeparation(upper: readonly ScoreInk[], lower: readonly ScoreInk[]): number {
  if (!upper.length || !lower.length) return -Infinity
  const a = contours.get(upper), b = contours.get(lower)
  // A header or a single fixed rule needs no active heap at all. Keep the
  // same strict overlap test, including infinite spans and zero-width ink.
  if (upper.length === 1 || lower.length === 1) {
    const singleUpper = upper.length === 1, fixed = singleUpper ? upper[0]! : lower[0]!
    if (fixed.right <= fixed.left) return -Infinity
    const moving = singleUpper ? lower : upper
    if (fixed.left === -Infinity && fixed.right === Infinity && Number.isFinite(singleUpper ? fixed.bottom : fixed.top) && contours.has(moving)) {
      let bounds = fullSpanExtrema.get(moving)
      if (!bounds) {
        let top = Infinity, bottom = -Infinity, finite = true
        for (const piece of moving) {
          if (piece.left >= Infinity) break
          if (piece.right <= piece.left || piece.right <= -Infinity) continue
          top = Math.min(top, piece.top); bottom = Math.max(bottom, piece.bottom)
          finite &&= Number.isFinite(piece.top) && Number.isFinite(piece.bottom)
        }
        bounds = { top, bottom, finite }; fullSpanExtrema.set(moving, bounds)
      }
      if (bounds.finite) return singleUpper ? fixed.bottom - bounds.top : bounds.bottom - fixed.top
    }
    let distance = -Infinity
    for (const piece of moving) {
      if (piece.left >= fixed.right) break
      if (piece.right <= piece.left || piece.right <= fixed.left) continue
      distance = Math.max(distance, singleUpper ? fixed.bottom - piece.top : piece.bottom - fixed.top)
    }
    return distance
  }
  // The search compares a measured row with multiple neighbors. Compile
  // each immutable edge on first use and share it across those comparisons.
  if (a && b) return contourSeparation(contour(upper, a, false), contour(lower, b, true))
  // At each start only the opposite set can constrain the distance.
  // Each live piece ending no later than a stronger piece is dominated
  // for every future start. Most music columns retain just one or two.
  const high: ScoreInk[] = [], low: ScoreInk[] = []
  let i = 0, j = 0, distance = -Infinity
  while (i < upper.length || j < lower.length) {
    const above = i < upper.length && (j === lower.length || upper[i]!.left <= lower[j]!.left)
    const ink = above ? upper[i++]! : lower[j++]!
    if (ink.right <= ink.left) continue
    const opposite = above ? low : high
    for (let k = opposite.length - 1; k >= 0; k--) {
      const piece = opposite[k]!
      if (piece.right <= ink.left) {
        const last = opposite.pop()!
        if (k < opposite.length) opposite[k] = last
      } else distance = Math.max(distance, above ? ink.bottom - piece.top : piece.bottom - ink.top)
    }
    if (above ? j === lower.length : i === upper.length) {
      if (!opposite.length) break
      continue
    }
    const own = above ? high : low
    let needed = true
    for (let k = own.length - 1; k >= 0; k--) {
      const piece = own[k]!
      if (piece.right <= ink.left || piece.right <= ink.right && (above ? piece.bottom <= ink.bottom : piece.top >= ink.top)) {
        const last = own.pop()!
        if (k < own.length) own[k] = last
      } else if (piece.right >= ink.right && (above ? piece.bottom >= ink.bottom : piece.top <= ink.top)) {
        needed = false
        break
      }
    }
    if (needed) own.push(ink)
  }
  return distance
}

// Only internally normalized geometry opts in. Public callers may pass mutable
// arrays, and still receive a fresh sweep on every call.
type Run = { left: number; right: number; value: number }
type CachedContours = { top?: Run[]; bottom?: Run[] }
const contours = new WeakMap<readonly ScoreInk[], CachedContours>()
export function cacheScoreInkSeparation(ink: readonly ScoreInk[]): void {
  if (!contours.has(ink)) contours.set(ink, {})
}
export function hasCachedScoreInkSeparation(ink: readonly ScoreInk[]): boolean { return contours.has(ink) }

/** Exact extremal contour, with changes only at real primitive edges. A row
 * reused against several neighbours no longer rebuilds the same active heap. */
function contour(ink: readonly ScoreInk[], saved: CachedContours, top: boolean): Run[] {
  const key = top ? 'top' : 'bottom'
  if (saved[key]) return saved[key]
  const result: Run[] = [], heap: ScoreInk[] = []
  const direction = top ? -1 : 1
  const higher = (a: ScoreInk, b: ScoreInk) => direction * a[key] > direction * b[key]
  const push = (piece: ScoreInk) => {
    // A stronger piece that lasts at least as long hides this edge for
    // its entire lifetime. Replacing a dominated leader preserves heap order.
    const leader = heap[0]
    if (leader) {
      if (leader.right >= piece.right && !higher(piece, leader)) return
      if (leader.right <= piece.right && !higher(leader, piece)) { heap[0] = piece; return }
    }
    let at = heap.length
    heap.push(piece)
    while (at) {
      const parent = (at - 1) >> 1
      if (!higher(piece, heap[parent]!)) break
      heap[at] = heap[parent]!; at = parent
    }
    heap[at] = piece
  }
  const expire = (x: number) => {
    while (heap.length && heap[0]!.right <= x) {
      const last = heap.pop()!
      if (!heap.length) break
      let at = 0
      while (at * 2 + 1 < heap.length) {
        let child = at * 2 + 1
        if (child + 1 < heap.length && higher(heap[child + 1]!, heap[child]!)) child++
        if (!higher(heap[child]!, last)) break
        heap[at] = heap[child]!; at = child
      }
      heap[at] = last
    }
  }
  let at = 0, x = ink[0]?.left ?? 0
  while (at < ink.length || heap.length) {
    if (!heap.length && at < ink.length) x = ink[at]!.left
    while (at < ink.length && ink[at]!.left <= x) {
      const piece = ink[at++]!
      if (piece.right > piece.left) push(piece)
    }
    expire(x)
    if (!heap.length) continue
    const leader = heap[0]!
    // A weaker interval ending under the leader cannot introduce an edge.
    // Skip its start rather than visiting and then merging identical runs.
    while (at < ink.length && ink[at]!.left < leader.right) {
      const next = ink[at]!
      if (next.right > next.left && (next.right > leader.right || higher(next, leader))) break
      at++
    }
    const right = Math.min(leader.right, at < ink.length ? ink[at]!.left : Infinity)
    const y = leader[key], prior = result[result.length - 1]
    if (prior && prior.right === x && prior.value === y) prior.right = right
    else result.push({ left: x, right, value: y })
    x = right
  }
  return saved[key] = result
}
function contourSeparation(upper: readonly Run[], lower: readonly Run[]): number {
  let i = 0, j = 0, distance = -Infinity
  while (i < upper.length && j < lower.length) {
    const a = upper[i]!, b = lower[j]!
    if (Math.min(a.right, b.right) > Math.max(a.left, b.left)) distance = Math.max(distance, a.value - b.value)
    if (a.right <= b.right) i++
    if (b.right <= a.right) j++
  }
  return distance
}

// One row often has many possible neighbours. Extend and sweep each
// direction once, keeping the exact primitive endpoints for every pairing.
const visualContours = new WeakMap<readonly ScoreInk[], CachedContours & { expanded?: ScoreInk[] }>()
function visualContour(pieces: readonly ScoreInk[], top: boolean) {
  let saved = visualContours.get(pieces)
  if (!saved) visualContours.set(pieces, saved = {})
  const key = top ? 'top' : 'bottom'
  if (saved[key]) return saved[key]
  let extended = saved.expanded
  if (!extended) {
    let left = Infinity, right = -Infinity
    for (const item of pieces) { left = Math.min(left, item.left); right = Math.max(right, item.right) }
    extended = pieces.map(item => ({ ...item, left: Math.max(left, item.left - 12), right: Math.min(right, item.right + 12) }))
      .sort((a, b) => a.left - b.left)
    saved.expanded = extended
  }
  const result = contour(extended, saved, top)
  if (saved.top && saved.bottom) saved.expanded = undefined
  return result
}

/** Compress directional ink witnesses into a weighted mean deficit.
 * The caller bounds the full overlap span from above. Every contributing
 * interval is contained in both full contours, with no greater deficit.
 */
export function scoreVisualInkGapWitness(upperInk: readonly ScoreInk[], lowerInk: readonly ScoreInk[],
  minimumDistance: number, maximumSpan: number) {
  const upper = visualContour(upperInk, false), lower = visualContour(lowerInk, true)
  const { comfortable } = scoreLayoutConfig.spacing.vertical
  let span = 0, moment = 0
  for (let i = 0, j = 0; i < upper.length && j < lower.length;) {
    const a = upper[i]!, b = lower[j]!
    const length = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const deficit = comfortable + Math.min(0, a.value - b.value - minimumDistance)
    if (length > 0 && deficit > 0) {
      span += length
      moment += length * deficit
    }
    if (a.right <= b.right) i++
    if (b.right <= a.right) j++
  }
  if (span > 0) return { weight: span / maximumSpan, deficit: moment / span }
}

const visualPairs = new WeakMap<readonly ScoreInk[], WeakMap<readonly ScoreInk[], { parts: number[]; span: number; distance?: number; value?: number }>>()
/** Mean squared visual clearance deficit over the exact overlap of 24px
 * horizontal neighbourhoods. Ink itself is never expanded for collision. */
export function scoreVisualInkGapCost(upperInk: readonly ScoreInk[], lowerInk: readonly ScoreInk[], baselineDistance: number): number {
  if (!upperInk.length || !lowerInk.length) return 0
  let pairs = visualPairs.get(upperInk)
  if (!pairs) visualPairs.set(upperInk, pairs = new WeakMap())
  let pair = pairs.get(lowerInk)
  if (!pair) {
    const upper = visualContour(upperInk, false), lower = visualContour(lowerInk, true)
    let i = 0, j = 0, span = 0
    const parts: number[] = []
    while (i < upper.length && j < lower.length) {
      const a = upper[i]!, b = lower[j]!, width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      if (width > 0) { parts.push(a.value - b.value, width); span += width }
      if (a.right <= b.right) i++
      if (b.right <= a.right) j++
    }
    pair = { parts, span }
    pairs.set(lowerInk, pair)
  }
  if (pair.distance===baselineDistance) return pair.value!
  let total=0
  const { comfortable, minimum } = scoreLayoutConfig.spacing.vertical
  for (let i = 0; i < pair.parts.length; i += 2) {
    const deficit = Math.max(0, comfortable - Math.max(0, baselineDistance - pair.parts[i]!))
    total += pair.parts[i + 1]! * deficit * deficit
  }
  pair.distance=baselineDistance
  return pair.value = pair.span ? total / pair.span / (comfortable - minimum) ** 2 : 0
}

/** Remove only primitives whose selected edge is already bounded by the union
 * of real equal-height anchors. The resulting collision channel is exact;
 * disjoint anchor spans never cover a gap or a protruding primitive. Anchors
 * use output coordinates; an optional projection transforms only input ink. */
export function scoreInkChannel(ink: readonly ScoreInk[], anchors: readonly ScoreInk[], edge: 'top' | 'bottom', projection?: { scale: number; xOffset: number; epsilon: number }): ScoreInk[] {
  const level = anchors[0]?.[edge]
  if (anchors.some(anchor => anchor[edge] !== level)) throw new Error('Channel anchors must share one vertical edge')
  const intervals: { left: number; right: number }[] = []
  for (const anchor of [...anchors].sort((a, b) => a.left - b.left)) {
    if (anchor.right <= anchor.left) continue
    const prior = intervals.at(-1)
    if (prior && anchor.left < prior.right) prior.right = Math.max(prior.right, anchor.right)
    else intervals.push({ left: anchor.left, right: anchor.right })
  }
  const covers = (left: number, right: number) => {
    let low = 0, high = intervals.length
    while (low < high) { const mid = (low + high) >>> 1; if (intervals[mid]!.right < right) low = mid + 1; else high = mid }
    return low < intervals.length && intervals[low]!.left <= left
  }
  const result = [...anchors]
  for (const piece of ink) {
    if (!projection) {
      if (level === undefined || piece.right <= piece.left || (edge === 'top' ? piece.top < level : piece.bottom > level) || !covers(piece.left, piece.right)) result.push(piece)
      continue
    }
    const { scale, xOffset, epsilon } = projection
    const left = (piece.left + xOffset) * scale + epsilon, right = (piece.right + xOffset) * scale - epsilon
    if (right <= left) continue
    const value = edge === 'top' ? piece.top * scale + epsilon : piece.bottom * scale - epsilon
    if (level !== undefined && (edge === 'top' ? value >= level : value <= level) && covers(left, right)) continue
    result.push({ left, right, top: piece.top * scale + epsilon, bottom: piece.bottom * scale - epsilon })
  }
  return result
}
