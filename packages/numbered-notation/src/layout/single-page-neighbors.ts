import { visualPageBound } from './visual-bound.js'
import { pageFrontierPlans } from './page-frontier.js'
import { scoreWidthPolicyState } from './width-candidate-policy.js'
import { scoreLayoutConfig } from '../score-layout-config.js'
import { scoreHeaderGap, type ScoreVerticalSpacing } from './policy.js'
import { scoreLyricRowGap } from './lyric-coverage.js'
import { scorePageCollision, scoreImmutablePageCollision, scorePageDistance } from './page-collision.js'
import { scoreVisualInkGapWitness } from './ink-separation.js'
import { scorePageGeometry, sortedScorePageInk, visualPieces } from './page-geometry.js'
import type { ScoreInk, ScorePageBlock } from './geometry.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import type { prepareScoreRowSearch } from './row-planning.js'

type Graph = readonly (readonly ScoreLineCandidate[])[]

type SinglePageBounds = {
  available: number; gap: number; row: (start: number, end: number) => ScorePageBlock
  frontierRow?: (start: number, end: number) => ScorePageBlock
  headerRows?: number
  instrumentalSpacing?: ScoreVerticalSpacing
  lyricSpacing?: ScoreVerticalSpacing
  fullEnding?: ReturnType<typeof prepareScoreRowSearch>['fullEnding']
  /** A certified full-frame ending can use its adapter's fixed-width bound. */
  fullEndingRow?: (start: number, end: number) => ScorePageBlock
  endingWidth?: (ends: readonly number[], first: number, index: number) => number
  sectionEnd?: (end: number) => boolean
  minimumCore?: number
  budget?: ReturnType<ReturnType<typeof prepareScoreRowSearch>['neighborBudget']>
  offer?: (ends: number[], cost?: { spacingCost: number; overflowCost: number }) => void
  fullWidthHeaderGap?: number
}

/** A one-page proof uses only adjacent rows and the minimum gap. Cache each
 * row and pair once. Never compare abstract staff rules to positioned ink.
 * Omitting nonadjacent pairs can only relax the required height. */
export function singlePageProof(size: number, page: SinglePageBounds) {
  // Match pagination tolerance and allow for suffix addition order.
  const limit = page.available + 1e-6 + 256 * Number.EPSILON * size * Math.max(1, page.available)
  const rows: Row[][] = Array.from({ length: size }, () => [])
  function prepare(end: number, block: ScorePageBlock) {
    const exact = block.resolvedInk ? scorePageGeometry(block, true) : undefined
    const geometry = exact ? undefined : block.lowerBoundGeometry
    const axis = block.baseline ?? 0
    let top = geometry?.top ?? Infinity
    let bottom = geometry?.bottom ?? axis
    if (!geometry && (!exact || !block.core || page.fullWidthHeaderGap !== undefined)) for (const piece of block.ink ?? []) {
      top = Math.min(top, piece.top)
      bottom = Math.max(bottom, piece.bottom)
    }
    const first = page.fullWidthHeaderGap === undefined ? -Infinity
      : scorePageDistance({ collision: -top, edge: -Infinity }, page.gap, -Infinity) - page.fullWidthHeaderGap
    const core = block.core ?? { top, bottom }
    const above = geometry?.topInk ?? exact?.ink
    const below = geometry?.bottomInk ?? exact?.ink
    let collisionTop = Infinity, collisionBottom = -Infinity
    if (above) for (const ink of above) collisionTop = Math.min(collisionTop, ink.top)
    if (below) for (const ink of below) collisionBottom = Math.max(collisionBottom, ink.bottom)
    if (exact) { collisionTop += axis; collisionBottom += axis }
    return {
      end, block, exact, axis, layers: exact ? block.lyricLayers ?? 0 : undefined, resolved: block.resolvedInk,
      first: Math.max(first, -core.top), bottom: exact ? exact.bottom + axis : bottom, core, space: geometry?.coordinateSpace,
      above, below, collisionTop, collisionBottom,
      sortedAbove: undefined as readonly ScoreInk[] | undefined,
      sortedBelow: undefined as readonly ScoreInk[] | undefined,
      distances: undefined as WeakMap<object, number> | undefined,
      minimumDistances: undefined as number[] | undefined, minimumRows: undefined as object[] | undefined }
  }
  type Row = ReturnType<typeof prepare>
  // Count feasibility only needs the core. Leave expensive directional
  // geometry suspended until an actual adjacent pair needs it.
  const pending: ScorePageBlock[][] = Array.from({ length: size }, () => [])
  const extent = (start: number, end: number) => {
    const index = end - start
    const row = rows[start]![index]
    if (row) return row.core.bottom - row.core.top
    const block = pending[start]![index] ??= page.row(start, end)
    return block.core ? block.core.bottom - block.core.top : 0
  }
  const at = (start: number, end: number) => {
    let row = rows[start]![end - start]
    if (!row) { row = prepare(end, pending[start]![end - start] ?? page.row(start, end)); rows[start]![end - start] = row }
    return row
  }
  function distance(upper: Row, lower: Row, gap = page.gap) {
    if (gap !== page.gap) return measureDistance(upper, lower, gap)
    // Most proofs use this gap repeatedly. Match row identity as well as
    // the endpoint because resolved rows and shortened endings can share it.
    const index = lower.end - upper.end
    if (upper.minimumRows?.[index] === lower) return upper.minimumDistances![index]!
    const value = measureDistance(upper, lower, gap)
    upper.minimumRows ??= []
    upper.minimumDistances ??= []
    upper.minimumRows[index] = lower
    upper.minimumDistances[index] = value
    return value
  }
  function measureDistance(upper: Row, lower: Row, gap: number) {
    const core = upper.core.bottom - lower.core.top + gap
    if (upper.space !== lower.space || !upper.below?.length || !lower.above?.length) return core
    const envelope = upper.collisionBottom - lower.collisionTop + gap * scoreLayoutConfig.page.collisionGapRatio
    const tolerance = 128 * Number.EPSILON * Math.max(1, Math.abs(core), Math.abs(envelope))
    if (envelope < core - tolerance) return core
    let collision = upper.distances?.get(lower)
    if (collision === undefined) {
      if (upper.exact && lower.exact) {
        collision = scoreImmutablePageCollision(upper.exact, lower.exact).collision
      } else {
        // Core clearance often proves the distance using only the envelope.
        // Prepare sorted channels once, on the first pair that needs ink.
        const below = upper.sortedBelow ??= sortedScorePageInk(upper.below, 0, true)
        const above = lower.sortedAbove ??= sortedScorePageInk(lower.above, 0, true)
        collision = scorePageCollision({ ink: below }, { ink: above }).collision
      }
      const upperAxis = upper.exact ? upper.axis : 0
      const lowerAxis = lower.exact ? lower.axis : 0
      // Optimistic rows use their adapter's raw coordinates. Move the
      // normalized collision back to those axes with room for roundoff.
      if ((upperAxis || lowerAxis) && Number.isFinite(collision)) collision += upperAxis - lowerAxis
        - 64 * Number.EPSILON * Math.max(1, Math.abs(upperAxis), Math.abs(lowerAxis), Math.abs(collision))
      upper.distances ??= new WeakMap()
      upper.distances.set(lower, collision)
    }
    return Math.max(core, collision + gap * scoreLayoutConfig.page.collisionGapRatio)
  }
  // Ending width depends on the complete sequence since the last section
  // boundary. Require the full prefix unless the ending is proven full width.
  const tails = new Map<string, Row>()
  const fullTails = new Map<number, Row>()
  const endingWidths = new Map<number, Map<number, Row>>()
  const sectionEnds = page.sectionEnd && Array.from({ length: size + 1 }, (_, i) => i > 0 && page.sectionEnd!(i))
  function tailKey(ends: readonly number[], index: number) {
    let first = index
    while (first && !sectionEnds![ends[first - 1]!]) first--
    if (page.fullEnding?.(ends, first, index)) return 'full:' + (ends[index - 1] ?? 0) + ':' + ends[index]
    let key = String(ends[first - 1] ?? 0)
    for (; first <= index; first++) key += ',' + ends[first]
    return key
  }
  const vertical = page.instrumentalSpacing ?? page.lyricSpacing
  const visual = vertical && visualPageBound(vertical, limit, page.headerRows ?? 0)
  const blocks: ScorePageBlock[] = []
  // Consecutive neighbors usually share their opening rows. Retain only the
  // last visited prefix, including its original floating-point addition order.
  // Any newly resolved geometry invalidates these baseline measurements.
  const precedingEnds: number[] = [], precedingRows: Row[] = [], precedingBaselines: number[] = []
  let precedingLength = 0, precedingOverflow = false
  const spacing = page.lyricSpacing
  const gap = Math.max(page.gap, page.instrumentalSpacing?.minimum ?? page.gap, spacing?.minimum ?? page.gap)
  const capacity = limit - (page.headerRows ?? 0) * (scoreHeaderGap(gap) - scoreHeaderGap(page.gap))
  const visualSpans = new WeakMap<ScorePageBlock, { ink: readonly ScoreInk[]; span: number }>()
  const visualWitnesses = new WeakMap<Row, WeakMap<Row, ReturnType<typeof scoreVisualInkGapWitness> | null>>()
  function exactVisual(row: Row) {
    if (!row.exact) return
    let visual = visualSpans.get(row.block)
    if (!visual) {
      const ink = visualPieces({ block: row.block, ...row.exact })
      let left = Infinity, right = -Infinity
      for (const piece of ink) { left = Math.min(left, piece.left); right = Math.max(right, piece.right) }
      visual = { ink, span: right - left }
      visualSpans.set(row.block, visual)
    }
    return visual
  }
  function visualWitness(upper: Row, lower: Row) {
    // At least one exact row is needed to bound the normalizing overlap.
    if (!upper.block.core || !lower.block.core || (!upper.exact && !lower.exact) || upper.space || lower.space) return
    let pairs = visualWitnesses.get(upper)
    if (!pairs) visualWitnesses.set(upper, pairs = new WeakMap())
    const saved = pairs.get(lower)
    if (saved !== undefined) return saved
    const a = exactVisual(upper), b = exactVisual(lower)
    const above = a?.ink ?? upper.below, below = b?.ink ?? lower.above
    const span = Math.min(a?.span ?? Infinity, b?.span ?? Infinity)
    let witness: ReturnType<typeof scoreVisualInkGapWitness>
    if (above?.length && below?.length && span > 0 && Number.isFinite(span)) {
      const local = spacing ? upper.layers === undefined ? page.gap : scoreLyricRowGap(gap, spacing, upper.layers) : gap
      const minimum = distance(upper, lower, local) - (a ? upper.axis : 0) + (b ? lower.axis : 0)
      witness = scoreVisualInkGapWitness(above, below, minimum - 1e-6, span)
    }
    pairs.set(lower, witness ?? null)
    return witness
  }
  function visualWitnessesFit(count: number, extra: number, budget: number) {
    let target = 0, inverseWeight = 0, broadTarget = 0, broadInverseWeight = 0
    for (let i = 1; i < count; i++) {
      const witness = visualWitness(precedingRows[i - 1]!, precedingRows[i]!)
      if (!witness) continue
      const { weight, deficit } = witness
      const inverse = 1 / weight
      target += deficit
      inverseWeight += inverse
      // A short witness may weaken the combined bound. Also constrain the
      // links that cover a substantial part of the available overlap.
      if (weight >= .4) {
        broadTarget += deficit
        broadInverseWeight += inverse
      }
    }
    // The additional baseline distances sum to at most the page's spare
    // height. Cauchy–Schwarz bounds the weighted sum of squared shortfalls
    // even when the extra space is assigned independently to each link.
    const all = target > extra ? (target - extra) ** 2 / inverseWeight : 0
    const broad = broadTarget > extra ? (broadTarget - extra) ** 2 / broadInverseWeight : 0
    const { comfortable, minimum } = scoreLayoutConfig.spacing.vertical
    return Math.max(all, broad) <= budget * (comfortable - minimum) ** 2 + 1e-5
  }
  function fits(ends: readonly number[], horizontal = 0, maximum = Infinity) {
    let common = 0
    while (common < precedingLength && common < ends.length && precedingEnds[common] === ends[common]) common++
    if (common > 0 && common === precedingLength && precedingOverflow) return false
    precedingLength = common
    precedingOverflow = false
    blocks.length = Math.min(blocks.length, common)
    let prefix = blocks.length ? precedingBaselines[blocks.length - 1]! : 0
    let previous = precedingRows[common - 1], baseline = precedingBaselines[common - 1] ?? 0
    for (let i = common; i < ends.length; i++) {
      const end = ends[i]!
      let tail: Row | undefined
      if (sectionEnds?.[end]) {
        const key = tailKey(ends, i)
        tail = tails.get(key)
        if (!tail && page.fullEndingRow && key.startsWith('full:')) {
          const start = previous?.end ?? 0, interval = start * (size + 1) + end
          tail = fullTails.get(interval)
          if (!tail) {
            try { tail = prepare(end, page.fullEndingRow(start, end)) }
            catch { tail = at(start, end) } // Retain the ordinary bound if optional geometry is unavailable.
            fullTails.set(interval, tail)
          }
        }
      }
      const row: Row = tail ?? at(previous?.end ?? 0, end)
      const local = spacing && previous
        ? previous.layers === undefined ? page.gap : scoreLyricRowGap(gap, spacing, previous.layers)
        : gap
      baseline = previous ? baseline + distance(previous, row, local) : row.first
      if (visual && i === blocks.length && row.resolved && row.block.core) {
        blocks.push(row.block)
        prefix = baseline
      }
      precedingEnds[i] = end
      precedingRows[i] = row
      precedingBaselines[i] = baseline
      precedingLength = i + 1
      if (baseline + row.bottom > capacity) {
        precedingOverflow = true
        return false
      }
      previous = row
    }
    if (!visual || !Number.isFinite(maximum) || ends.length < 2) return true
    const budget = (maximum - horizontal) * (ends.length - 1)
    // Keep the optimistic height of the unresolved suffix. Only charge
    // resolved links, but divide their loss by the entire page's link count.
    if (blocks.length >= 2) {
      const suffix = baseline - prefix + previous!.bottom - (blocks.at(-1)!.baseline ?? 0)
      if (!visual(blocks, budget, suffix)) return false
    }
    return visualWitnessesFit(ends.length, Math.max(0, capacity - baseline - previous!.bottom) + 1e-6, budget)
  }
  // Distances use row identity on both sides, so replacing an optimistic
  // bound with exact ink also invalidates both adjacent pair distances.
  function resolve(ends: readonly number[], index: number, block: ScorePageBlock, width?: number) {
    const end = ends[index]!, start = ends[index - 1] ?? 0
    if (sectionEnds?.[end]) {
      const key = tailKey(ends, index)
      let row = tails.get(key)
      if (!row) {
        row = prepare(end, block)
        tails.set(key, row)
        precedingLength = 0
      }
      if (width !== undefined) {
        const interval = start * (size + 1) + end
        let widths = endingWidths.get(interval)
        if (!widths) { widths = new Map(); endingWidths.set(interval, widths) }
        widths.set(width, row)
      }
      return
    }
    if (!rows[start]![end - start]?.resolved) {
      rows[start]![end - start] = prepare(end, block)
      precedingLength = 0
    }
  }
  // Only a scheduling hint. Measure the fewest-row seed with the same
  // adjacent geometry as the proof; other seeds can have a different height.
  function pilotOccupancy(plans: readonly number[][]) {
    const ends = plans.reduce((a, b) => a.length <= b.length ? a : b)
    let previous: Row | undefined, y = 0
    for (const end of ends) {
      const row: Row = at(previous?.end ?? 0, end)
      y = previous ? y + distance(previous, row) : row.first
      previous = row
    }
    return (y + (previous?.bottom ?? 0)) / page.available
  }
  function resolvedBlocks(ends: readonly number[]) {
    // Exact ending-width selection can be more expensive than a failed row
    // lookup. Resolve it only after every ordinary row is already reusable.
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i]!, start = ends[i - 1] ?? 0
      if (!sectionEnds?.[end] && !rows[start]![end - start]?.resolved) return
    }
    const blocks: ScorePageBlock[] = []
    for (let i = 0; i < ends.length; i++) {
      const end = ends[i]!
      let row = sectionEnds?.[end] ? tails.get(tailKey(ends, i)) : rows[ends[i - 1] ?? 0]![end - (ends[i - 1] ?? 0)]
      if (!row && page.endingWidth) {
        const widths = endingWidths.get((ends[i - 1] ?? 0) * (size + 1) + end)
        if (widths) {
          let first = i
          while (first && !sectionEnds![ends[first - 1]!]) first--
          row = widths.get(page.endingWidth(ends, first, i))
          if (row) {
            tails.set(tailKey(ends, i), row)
            precedingLength = 0
          }
        }
      }
      if (!row?.resolved) return
      blocks.push(row.block)
    }
    return blocks
  }
  return { at, distance, limit, fits, resolve, resolvedBlocks, extent, pilotOccupancy, known: (start: number, end: number) => rows[start]![end - start] }
}

/** Relax the neighborhood to the complete graph. If even its lowest
 * horizontal costs or shortest height cannot fit, skip the entire count.
 * For small sets, checking individual paths avoids measuring unused rows. */
type MinimumGapEdge = { end: number; squares: number; expanded: number; overflow: number }
const minimumGapEdgeCache = new WeakMap<object, WeakMap<object, readonly (readonly MinimumGapEdge[])[]>>()

function minimumGapsByCount(graph: Graph, page: SinglePageBounds, proof: ReturnType<typeof singlePageProof>,
  eligible: number[][], maximum: number, costLimit: number) {
  const { budget } = page
  const { at, limit } = proof
  const gaps = new Float64Array(maximum + 1).fill(page.gap)
  // Small seed sets are checked directly below. The lower-bound DP only
  // pays for itself when many seeds share the same row-count feasibility.
  if (budget && eligible.length > 12) {
    // At fixed count minimize each nonnegative sum independently.
    // Different minimizing paths can only make this test more permissive.
    const n = graph.length
    let byBudget = minimumGapEdgeCache.get(graph as object)
    if (!byBudget) {
      byBudget = new WeakMap<object, readonly (readonly MinimumGapEdge[])[]>()
      minimumGapEdgeCache.set(graph as object, byBudget)
    }
    let costs = byBudget.get(budget.rowAt as object)
    if (!costs) {
      costs = graph.map((edges, start) => edges.map(({ end }) => {
        const row = budget.rowAt(start, end)
        return { end, squares: row.cramped ** 2, expanded: row.expanded, overflow: row.overflow }
      }))
      byBudget.set(budget.rowAt as object, costs)
    }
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
      const cost = budget.cost(next[n * 3]!, next[n * 3 + 1]!, next[n * 3 + 2]!, count)
      if (cost > costLimit) gaps[count] = Infinity
      else if (page.instrumentalSpacing) {
        gaps[count] = Math.max(page.gap, page.instrumentalSpacing.minimum)
      }
      const swap = previous; previous = next; next = swap
    }
    if (!eligible.some(plan => Number.isFinite(gaps[plan.length]))) return gaps
  }
  if (eligible.length > 12 && maximum >= 14) {
    const n = graph.length
    const edges = graph.map((group, start) => group.map(({ end }) => {
      if (start && end < n) return { end, height: proof.extent(start, end) + page.gap }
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
      if (next[n]! > limit) gaps[count] = Infinity
      const swap = previous; previous = next; next = swap
    }
  }
  return gaps
}

/** Two moved boundaries can replace only two pairs of adjacent rows and their
 * incident links. Relax their replacement to the global core floor and zero
 * excess clearance. Retain every unaffected, already measured constraint. */
function knownNeighborHeightFloor(plan: readonly number[], proof: ReturnType<typeof singlePageProof>,
  gap: number, minimumCore: number) {
  const count = plan.length
  const rowDrops = new Float64Array(count), linkDrops = new Float64Array(count + 1)
  const regions = new Float64Array(count)
  let height = gap * (count - 1)
  let scale = Math.max(1, Math.abs(gap), Math.abs(minimumCore))
  let previous: ReturnType<typeof proof.known>
  for (let i = 0; i < count; i++) {
    const row = proof.known(plan[i - 1] ?? 0, plan[i]!)
    let value = minimumCore
    if (row) {
      scale = Math.max(scale, Math.abs(row.core.top), Math.abs(row.core.bottom), Math.abs(row.first), Math.abs(row.bottom))
      value = row.core.bottom - row.core.top
      if (i === 0) value += row.first + row.core.top
      if (i + 1 === count) value += row.bottom - row.core.bottom
    }
    height += value
    rowDrops[i] = Math.max(0, value - minimumCore)
    if (previous && row) {
      const extra = proof.distance(previous, row, gap) - (previous.core.bottom - row.core.top + gap)
      height += extra
      linkDrops[i] = Math.max(0, extra)
    }
    previous = row
  }
  let removed = 0, earlier = -Infinity
  for (let i = 0; i + 1 < count; i++) {
    const region = rowDrops[i]! + rowDrops[i + 1]! + linkDrops[i]! + linkDrops[i + 1]! + linkDrops[i + 2]!
    regions[i] = region
    removed = Math.max(removed, region)
    // Regions three or more boundaries apart are disjoint. Keep the largest
    // earlier region while checking the two overlapping cases explicitly.
    if (i >= 3) earlier = Math.max(earlier, regions[i - 3]!)
    removed = Math.max(removed, earlier + region)
    if (i >= 1) removed = Math.max(removed,
      regions[i - 1]! + region - rowDrops[i]! - linkDrops[i]! - linkDrops[i + 1]!)
    if (i >= 2) removed = Math.max(removed, regions[i - 2]! + region - linkDrops[i]!)
  }
  const tolerance = 1e-5 + 8192 * Number.EPSILON * count * Math.max(scale, Math.abs(height), Math.abs(removed))
  return Number.isFinite(height) && Number.isFinite(removed) ? height - removed - tolerance : -Infinity
}

/** Enumerate exactly the union of two rounds of legal unit moves. */
export function singlePageNeighbors(graph: Graph, plans: readonly number[][], page: SinglePageBounds, proof = singlePageProof(graph.length, page)) {
  const { at } = proof
  type Row = ReturnType<typeof at>
  const { budget } = page
  const seen = new Set<string>()
  const encode = (plan: number[]) => graph.length < 1024
    ? String.fromCharCode(...plan) : plan.join(',')
  const neighbors: number[][] = []
  const eligible = plans.filter(plan => plan.length >= 2 &&
    plan.length * (page.minimumCore ?? 0) + (plan.length - 1) * page.gap <= proof.limit)
  if (!eligible.length) return neighbors
  // Suffix height bounds depend on the target endpoint suffix and row
  // identity. Intern identical suffixes across seed plans so the same exact
  // completion proof is evaluated only once for each positioned row.
  const suffixChildren = new Map<number, Map<number, number>>()
  const suffixIds = new Map<number[], number[]>()
  let nextSuffixId = 1
  for (const plan of eligible) {
    const ids = Array<number>(plan.length + 1).fill(0)
    for (let i = plan.length - 1; i >= 0; i--) {
      const next = ids[i + 1]!
      let children = suffixChildren.get(next)
      if (!children) { children = new Map(); suffixChildren.set(next, children) }
      let id = children.get(plan[i]!)
      if (id === undefined) { id = nextSuffixId++; children.set(plan[i]!, id) }
      ids[i] = id
    }
    suffixIds.set(plan, ids)
  }
  const remainingBySuffix: (Map<Row, number> | undefined)[] = []
  let maximum = 0
  for (const plan of eligible) {
    seen.add(encode(plan))
    maximum = Math.max(maximum, plan.length)
  }
  // Only an accepted proposal can improve the incumbent during enumeration.
  let costLimit = budget?.maximum ?? Infinity
  const gaps = minimumGapsByCount(graph, page, proof, eligible, maximum, costLimit)
  const edges = graph.map((group, start) => {
    const byLength: ScoreLineCandidate[] = []
    const allowed: boolean[] = []
    let ordered = true, previous = start
    for (const edge of group) {
      const length = edge.end - start
      byLength[length] = edge
      if (edge.density <= 1) allowed[length] = true
      ordered &&= edge.end > previous
      previous = edge.end
    }
    return { byLength, allowed, ordered }
  })
  const legal = (start: number, end: number) => edges[start]?.allowed[end - start] === true
  // Intermediate moves need not fit the page. Only reject a prefix if
  // even its shortest legal completion would exceed the available height.
  for (const plan of eligible) {
    const gap = gaps[plan.length]!
    if (!Number.isFinite(gap)) continue
    const distance = (upper: Row, lower: Row) => proof.distance(upper, lower, gap)
    const limit = proof.limit - (page.headerRows ?? 0) * (scoreHeaderGap(gap) - scoreHeaderGap(page.gap))
    const canMove = (i: number, end: number) => legal(plan[i - 1] ?? 0, end) && legal(end, plan[i + 1]!)
    if (!plan.some((end, i) => i + 1 < plan.length && (canMove(i, end - 1) || canMove(i, end + 1)))) continue
    if (knownNeighborHeightFloor(plan, proof, gap, page.minimumCore ?? 0) > limit) continue
    // Once both moves have been spent, the unchanged suffix is forced.
    // Evaluate its exact adjacent distances once per seed. Keep graph order
    // so ties are reduced in the same order as the complete traversal.
    let original: Row[] = []
    // A legal final partition may pass through an infeasible intermediate.
    // The caller enters with one move spent; two moves use the fixed suffix
    // below, so only one memoized layer is needed, allocated on demand.
    const planSuffixIds = suffixIds.get(plan)!
    function remaining(row: Row, i: number): number {
      if (i === plan.length) return row.bottom
      const suffixId = planSuffixIds[i]!
      const cached = remainingBySuffix[suffixId]?.get(row)
      if (cached !== undefined) return cached
      let least = Infinity
      for (let offset = -1; offset <= 1; offset++) {
        const edge = edges[row.end]?.byLength[plan[i]! + offset - row.end]
        if (!edge) continue
        const delta = Math.abs(edge.end - plan[i]!)
        if (delta > 1 || (i + 1 === plan.length && delta)) continue
        if (delta && (edge.density > 1 || !legal(edge.end, plan[i + 1]!))) continue
        const next = at(row.end, edge.end)
        const rest = delta
          ? i + 1 === plan.length ? next.bottom
            : distance(next, original[i + 1]!) + tail[i + 1]!
          : remaining(next, i + 1)
        least = Math.min(least, distance(row, next) + rest)
      }
      (remainingBySuffix[suffixId] ??= new Map()).set(row, least)
      return least
    }
    // Once the last move is used the suffix is fixed. Combine its sums
    // with the changed prefix before encoding or allocating the partition.
    const path = plan.slice()
    const squaresAfter = new Float64Array(plan.length + 1), expandedAfter = squaresAfter.slice(), overflowAfter = squaresAfter.slice()
    const meansAfter = squaresAfter.slice(), variationsAfter = squaresAfter.slice()
    const roundoff = 512 * Number.EPSILON * plan.length
    const costScale = Math.max(1, budget ? costLimit : 0)
    let tail = new Float64Array(plan.length)
    let geometryReady = false
    function prepareGeometry() {
      if (geometryReady) return
      original = plan.map((end, i) => at(plan[i - 1] ?? 0, end))
      tail[plan.length - 1] = original.at(-1)!.bottom
      for (let i = plan.length - 2; i >= 0; i--)
        tail[i] = distance(original[i]!, original[i + 1]!) + tail[i + 1]!
      geometryReady = true
    }
    if (budget) for (let i = plan.length - 1; i >= 0; i--) {
      const row = budget.rowAt(plan[i - 1] ?? 0, plan[i]!)
      squaresAfter[i] = squaresAfter[i + 1]! + row.cramped ** 2
      expandedAfter[i] = expandedAfter[i + 1]! + row.expanded
      overflowAfter[i] = overflowAfter[i + 1]! + row.overflow
      const delta = row.deviation - meansAfter[i + 1]!
      meansAfter[i] = meansAfter[i + 1]! + delta / (plan.length - i)
      variationsAfter[i] = variationsAfter[i + 1]! + delta * (row.deviation - meansAfter[i]!)
    }
    // Visual vertical cost requires final resolved ink, so this candidate
    // bound includes only the horizontal terms it can prove.
    const emit = (sq: number, ex: number, ov: number) => {
      if (budget && budget.cost(sq, ex, ov, plan.length) > costLimit +
        256 * Number.EPSILON * plan.length * Math.max(1, costLimit)) return
      const key = encode(path)
      if (seen.has(key)) return
      const cost = budget?.horizontal(path)
      if (cost && cost.spacingCost + cost.overflowCost > costLimit) return
      seen.add(key)
      if (page.offer) {
        page.offer(path, cost)
        costLimit = budget?.maximum ?? Infinity
      } else neighbors.push(path.slice())
    }
    function visit(i: number, start: number, previous: Row | undefined, baseline: number, moves: number, legalFirst: boolean,
      squares = 0, expanded = 0, overflow = 0, mean = 0, variation = 0) {
      const group = edges[start]
      if (!group) return
      const target = plan[i]!, allowance = 2 - moves
      // Both notation adapters build edges in ascending endpoint order.
      // Keep the supplied order if a caller provides a different graph.
      const candidates = group.ordered ? group.byLength : graph[start]!
      const first = group.ordered ? Math.max(1, target - start - allowance) : 0
      const last = group.ordered ? Math.min(candidates.length, target - start + allowance + 1) : candidates.length
      for (let index = first; index < last; index++) {
        const edge = candidates[index]
        if (!edge) continue
        const end = edge.end, delta = end - target, used = moves + Math.abs(delta)
        if (used > 2 || (i + 1 === plan.length && end !== graph.length)) continue
        if ((start !== (plan[i - 1] ?? 0) || delta) && edge.density > 1) continue
        const cost = budget?.rowAt(start, end)
        const sq = squares + (cost?.cramped ?? 0) ** 2
        const ex = expanded + (cost?.expanded ?? 0)
        const ov = overflow + (cost?.overflow ?? 0)
        const prefixCost = budget?.cost(sq, ex, ov, plan.length) ?? 0
        if (budget && !(prefixCost <= costLimit)) continue
        const deviation = cost?.deviation ?? 0
        const nextMean = mean + (deviation - mean) / (i + 1)
        const nextVariation = variation + (deviation - mean) * (deviation - nextMean)
        // Adding observations cannot reduce the existing sum of squared
        // deviations. Divide by the final count for an admissible prefix
        // bound, with room for the final scorer's different addition order.
        const tolerance = roundoff * Math.max(costScale, Math.abs(nextVariation), nextMean ** 2 * (i + 1))
        if (prefixCost + scoreLayoutConfig.costWeights.uneven * Math.max(0, nextVariation) / plan.length > costLimit + tolerance) continue
        const step = legalFirst || Boolean(delta && canMove(i, plan[i]! + Math.sign(delta)))
        let finalRowCost: ReturnType<NonNullable<typeof budget>['rowAt']> | undefined
        if (used === 2) {
          if (!step || !legal(end, plan[i + 1]!)) continue
          finalRowCost = budget?.rowAt(end, plan[i + 1]!)
          const prefixCount = i + 2, suffixCount = plan.length - prefixCount
          const lastDeviation = finalRowCost?.deviation ?? 0
          const prefixMean = nextMean + (lastDeviation - nextMean) / prefixCount
          const prefixVariation = nextVariation + (lastDeviation - nextMean) * (lastDeviation - prefixMean)
          const combinedVariation = prefixVariation + variationsAfter[prefixCount]!
            + (prefixMean - meansAfter[prefixCount]!) ** 2 * prefixCount * suffixCount / plan.length
          const combinedTolerance = tolerance + roundoff * Math.max(costScale, Math.abs(combinedVariation),
            prefixMean ** 2 * prefixCount, meansAfter[prefixCount]! ** 2 * suffixCount)
          if (budget && budget.cost(sq + (finalRowCost?.cramped ?? 0) ** 2 + squaresAfter[i + 2]!,
            ex + (finalRowCost?.expanded ?? 0) + expandedAfter[i + 2]!,
            ov + (finalRowCost?.overflow ?? 0) + overflowAfter[i + 2]!, plan.length)
            + scoreLayoutConfig.costWeights.uneven * Math.max(0, combinedVariation) / plan.length > costLimit + combinedTolerance) continue
        }
        if (budget && i + 1 === plan.length && used) {
          path[i] = end
          emit(sq, ex, ov)
          path[i] = plan[i]!
          continue
        }
        prepareGeometry()
        const row = at(start, end)
        const y = previous ? baseline + distance(previous, row) : row.first
        if (used === 2) {
          const next = at(end, plan[i + 1]!)
          const rest = i + 2 < plan.length ? distance(next, original[i + 2]!) + tail[i + 2]! : next.bottom
          const height = y + distance(row, next) + rest
          if (height > limit) continue
          path[i] = end
          emit(sq + (finalRowCost?.cramped ?? 0) ** 2 + squaresAfter[i + 2]!,
            ex + (finalRowCost?.expanded ?? 0) + expandedAfter[i + 2]!, ov + (finalRowCost?.overflow ?? 0) + overflowAfter[i + 2]!)
        } else {
          if (used && y + remaining(row, i + 1) > limit) continue
          path[i] = end
          if (i + 1 < plan.length) visit(i + 1, end, row, y, used, step, sq, ex, ov, nextMean, nextVariation)
          else if (used) emit(sq, ex, ov)
        }
        path[i] = plan[i]!
      }
    }
    visit(0, 0, undefined, 0, 0, false)
  }
  return neighbors
}

/** Path belongs to the enumerator until it survives both the current cost
 * and positioned height bounds. Only then allocate an independent plan. */
export function visitScoreNeighbors(graph: Graph, plans: number[][], page: SinglePageBounds,
  search: ReturnType<typeof prepareScoreRowSearch>, proof: ReturnType<typeof singlePageProof>,
  width: number, font: number, maximum: () => number,
  offer: (ends: number[], cost: ReturnType<typeof search.horizontal>) => void,
  coarse = proof) {
  const budget = search.neighborBudget(width, maximum)
  singlePageNeighbors(graph, plans, { ...page, budget,
    offer(path, cost = search.horizontal(path)) {
      const total = cost.spacingCost + cost.overflowCost + font
      const limit = maximum()
      if (total > limit + 512 * Number.EPSILON * Math.max(1, total)) return
      if (proof.fits(path, total, limit)) offer(path.slice(), cost)
    },
  }, coarse === proof ? proof : { ...coarse, at: (start, end) => proof.known(start, end) ?? coarse.at(start, end) })
  // The two reader grid endpoints get a height-aware one-page pass.
  // Use a separate stable geometry cache so prior exact trials cannot
  // change the proposal set when width pruning or scheduling changes.
  const { middle, maximum: widest } = scoreLayoutConfig.pageWidth
  if ((width !== middle && width !== widest) || scoreWidthPolicyState().screen) return
  const remaining = search.neighborBudget(width, maximum()) ?? { maximum: Infinity, rowAt: search.rowAt }
  const geometry = singlePageProof(graph.length, { ...page, row: page.frontierRow ?? page.row })
  const frontier = pageFrontierPlans(graph, geometry, remaining, page.minimumCore ?? 0, page.gap, page.frontierRow ? coarse : geometry)
  const keys = new Set(plans.map(plan => plan.join(',')))
  for (const ends of frontier) {
    if (keys.has(ends.join(','))) continue
    const cost = search.horizontal(ends)
    const total = cost.spacingCost + cost.overflowCost + font
    if (total <= maximum() && proof.fits(ends, total, maximum())) offer(ends, cost)
  }
}
