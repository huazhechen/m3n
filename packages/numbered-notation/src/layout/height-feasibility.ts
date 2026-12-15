import { scoreVerticalComfort, scoreVerticalGapForBudget, scoreVerticalCost, type ScoreVerticalSpacing } from './policy.js'
import { scorePageCost } from './quality.js'
import { scorePageCollision, scorePageDistance, type ScoreCollision } from './page-collision.js'
import type { ScorePageGeometry } from './page-geometry.js'
import type { ScorePageBlock } from './geometry.js'

// Only adapters holding immutable proof geometry opt in. Keep horizontal
// sorting and pair separation independent of the vertical gap being tested.
type Ink = ScorePageGeometry['ink']
const sortedInk = new WeakMap<readonly Ink[number][], { axis: number; pieces: Ink }>()
const pairs = new WeakMap<Ink, WeakMap<Ink, ScoreCollision>>()
function normalize(ink: readonly Ink[number][], axis: number, immutable?: boolean) {
  const cached = immutable && sortedInk.get(ink)
  if (cached && cached.axis === axis) return cached.pieces
  const pieces = ink.map(piece => axis === 0 ? piece : ({ ...piece, top: piece.top - axis, bottom: piece.bottom - axis }))
    .sort((a,b) => a.left - b.left)
  if (immutable) sortedInk.set(ink, { axis, pieces })
  return pieces
}
function collision(upper: Ink, lower: Ink, immutable?: boolean) {
  if (!immutable) return scorePageCollision({ ink: upper }, { ink: lower })
  let row = pairs.get(upper)
  if (!row) pairs.set(upper, row = new WeakMap())
  let pair = row.get(lower)
  if (!pair) {
    pair = scorePageCollision({ ink: upper }, { ink: lower })
    row.set(lower, pair)
  }
  return pair
}

/** Optimistic pagination of a fixed plan. Optional one-sided ink constraints
 * strengthen the ordinary core/edge floor without requiring exact placement.
 * Every actual page is feasible here; longest fitting prefixes cannot need
 * more pages than the exact plan. */
export function scoreCorePageLowerBound(sources: readonly (ScorePageBlock | (() => ScorePageBlock))[], options: {
  pageHeight: number; margin: number; gap: number; vertical?: ScoreVerticalSpacing; headerGap: number
  immutableBlocks?: boolean; directional?: boolean; pageCeiling?: number
  /** Independent proofs aligned to the same row origins after baseline normalization; never cross their ink channels. */
  additionalBounds?: readonly (ScorePageBlock | (() => ScorePageBlock))[]
}): number {
  const {pageHeight,margin,gap,headerGap}=options
  type Prior = { coordinateSpace?: 'unpositioned-core'; bottom: number; music: boolean; scale: number; bottomInk?: ScorePageGeometry['ink']; additional?: { coordinateSpace?: 'unpositioned-core'; bottomInk: ScorePageGeometry['ink'] } }
  let page=1,baseline=0,previous:Prior|undefined
  for(let index=0;index<sources.length;index++) {
    const source=sources[index]!
    const block=typeof source==='function' ? source() : source
    const axis=block.baseline ?? 0
    const directional=options.directional ? block.lowerBoundGeometry : undefined
    let top = directional ? directional.top - axis : 0
    let bottom = directional ? directional.bottom - axis : 0
    if (!directional) {
      for (const piece of block.ink ?? []) {
        top = Math.min(top, piece.top - axis)
        bottom = Math.max(bottom, piece.bottom - axis)
      }
      for (const piece of block.boundaryInk ?? []) {
        top = Math.min(top, piece.top - axis)
        bottom = Math.max(bottom, piece.bottom - axis)
      }
    }
    const extraSource=options.directional ? options.additionalBounds?.[index] : undefined
    const extraBlock=typeof extraSource==='function' ? extraSource() : extraSource
    const extra=extraBlock?.lowerBoundGeometry, extraAxis=extraBlock?.baseline ?? 0
    if(extra){top=Math.min(top,extra.top-extraAxis);bottom=Math.max(bottom,extra.bottom-extraAxis)}
    if(bottom-top>pageHeight-2*margin+1e-6)return Infinity
    const coreTop=block.core ? block.core.top-axis : top,coreBottom=block.core ? block.core.bottom-axis : bottom
    const first=margin-top
    const music=Boolean(block.core)
    const localGap=options.vertical ? gap : block.coreGapBefore ?? gap*(previous?.scale ?? 1)
    let next=previous ? Math.max(first,baseline+previous.bottom-coreTop+(previous.music && music ? localGap : headerGap))+(block.gapBefore ?? 0) : first
    let bottomInk: ScorePageGeometry['ink']|undefined
    if(options.directional && (directional || block.resolvedInk)) {
      const topInk=normalize(directional?.topInk ?? block.ink ?? [], axis, options.immutableBlocks)
      bottomInk=directional?.bottomInk===directional?.topInk ? topInk : normalize(directional?.bottomInk ?? block.ink ?? [], axis, options.immutableBlocks)
      if(previous?.bottomInk && previous.coordinateSpace === directional?.coordinateSpace) {
        const pair=collision(previous.bottomInk, topInk, options.immutableBlocks)
        next=Math.max(next,Math.max(first,baseline+scorePageDistance(pair,localGap,-Infinity))+(block.gapBefore ?? 0))
      }
    }
    let additional: Prior['additional']
    if(extra) {
      const topInk=normalize(extra.topInk, extraAxis, options.immutableBlocks)
      additional={coordinateSpace:extra.coordinateSpace,bottomInk:extra.bottomInk===extra.topInk ? topInk : normalize(extra.bottomInk, extraAxis, options.immutableBlocks)}
      if(previous?.additional && previous.additional.coordinateSpace===extra.coordinateSpace) {
        const pair=collision(previous.additional.bottomInk, topInk, options.immutableBlocks)
        next=Math.max(next,Math.max(first,baseline+scorePageDistance(pair,localGap,-Infinity))+(block.gapBefore ?? 0))
      }
    }
    if(previous && next+bottom>pageHeight-margin+1e-6){page++;baseline=first}else baseline=next
    if(options.pageCeiling!==undefined && page>options.pageCeiling)return page
    previous={bottom:coreBottom,music,scale:block.coreGapScale ?? 1,bottomInk,coordinateSpace:directional?.coordinateSpace,additional}
  }
  return sources.length ? page : 0
}

/** A full-width core rule meets any contained musical primitive, even before
 * its horizontal anchor is solved. Separate abstract channels prevent an
 * unpositioned upper peak from falsely colliding with another lower peak.
 * Adapters must certify a common full-width span and contained music ink.
 * The tagged channels never collide with physically positioned ink. */
export function scoreUnpositionedCoreBound(core: { top: number; bottom: number }, music: { top: number; bottom: number }, edges = music): NonNullable<ScorePageBlock['lowerBoundGeometry']> {
  const rule = { left: 0, right: 2, top: core.top, bottom: core.bottom }
  return { coordinateSpace: 'unpositioned-core', top: Math.min(edges.top, music.top), bottom: Math.max(edges.bottom, music.bottom),
    topInk: [rule, { left: 0, right: 1, top: music.top, bottom: music.top }],
    bottomInk: [rule, { left: 1, right: 2, top: music.bottom, bottom: music.bottom }] }
}

/** Test a nonnegative vertical-cost budget against an optimistic fixed plan.
 * The fitted N must reach the inverted quadratic to meet that budget. A page
 * proof at this smaller required N can only reject an actually losing plan.
 * A page per music row may have no adjacent pair, hence no vertical cost. */
export function scoreCorePageCostCanWin(sources: readonly (ScorePageBlock | (() => ScorePageBlock))[], options: {
  pageHeight: number; margin: number; gap: number; vertical?: ScoreVerticalSpacing; headerGap: number
  additionalBounds?: readonly (ScorePageBlock | (() => ScorePageBlock))[]
  immutableBlocks?: boolean; directional?: boolean; minimumPages: number; maximumPages: number; musicRows: number
  horizontalCost: number; maximumCost: number; maxLyricLayers?: number
}): boolean {
  const vertical = options.vertical
  if (!vertical || vertical.maximum <= vertical.minimum) return true
  const comfortable = scoreVerticalComfort(vertical)
  const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(options.maximumCost), Math.abs(options.horizontalCost))
  for (let pages = options.minimumPages; pages <= options.maximumPages; pages++) {
    const budget = options.maximumCost - options.horizontalCost - scorePageCost(pages) + tolerance
    if (budget < 0) continue
    if (comfortable <= vertical.minimum || pages >= options.musicRows || budget >= scoreVerticalCost(vertical.minimum, vertical)) return true
    // Every term in the mean is at least the cost at maximum coverage.
    // Invert that relaxed curve to bound every physical row gap from below.
    const layers = options.maxLyricLayers ?? 0
    const reduction = (comfortable - vertical.minimum) * layers / (1 + layers)
    const needed = scoreVerticalGapForBudget(budget, vertical) - reduction
    const gap = Math.max(vertical.minimum, needed - 512 * Number.EPSILON * Math.max(1, Math.abs(needed)))
    if (gap <= vertical.minimum || scoreCorePageLowerBound(sources, { ...options, gap, pageCeiling: pages }) <= pages) return true
  }
  return false
}

/** A sole allowed page count needs only its required-gap cost proof. Testing
 * the minimum gap first would prepare more of a losing plan's lazy rows.
 * With a loose cost budget, retain the ordinary minimum-gap page preflight. */
export function scoreCorePagePlanCanWin(sources: readonly (ScorePageBlock | (() => ScorePageBlock))[],
  options: Parameters<typeof scoreCorePageCostCanWin>[1]): boolean {
  const budget = options.maximumCost - options.horizontalCost - scorePageCost(options.minimumPages)
  const penalizesCrowding = options.vertical && scoreVerticalComfort(options.vertical) > options.vertical.minimum
  const direct = !options.maxLyricLayers && penalizesCrowding && options.minimumPages === options.maximumPages && budget >= 0
    && budget < scoreVerticalCost(options.vertical!.minimum, options.vertical!) - 1e-10
  const pages = direct ? options.minimumPages : scoreCorePageLowerBound(sources, { ...options, pageCeiling: options.maximumPages })
  return pages <= options.maximumPages && scoreCorePageCostCanWin(sources, { ...options, minimumPages: pages })
}

/** A two-page plan must have a cut whose two spans fit independently.
 * A header-only first page is possible under greedy fallback, so include
 * the cut before the first music row as well. Only check affordable cuts. */
export function scoreTwoPageTurnCanWin(sources: Parameters<typeof scoreCorePageLowerBound>[0],
  options: Parameters<typeof scoreCorePageLowerBound>[1], rows: number,
  turnAt: (index: number) => number | undefined, horizontal: number, maximum: number, maxLyricLayers?: number) {
  const budget = maximum - horizontal - scorePageCost(2)
    + 512 * Number.EPSILON * Math.max(1, Math.abs(maximum), Math.abs(horizontal))
  if (budget < 0) return false
  const header = sources.length - rows
  if (header > 1) return true
  const vertical = options.vertical
  const one = { ...options, pageCeiling: 1 }
  // A balanced cut is more likely to fit both pages. Still visit every
  // legal cut, including a possible header-only first page.
  for (let offset = 0; offset < rows; offset++) {
    const i = Math.floor(rows / 2) + (offset % 2 ? -(offset + 1) / 2 : offset / 2)
    if (!header && !i) continue
    const remaining = budget - (turnAt(i) ?? 0)
    if (remaining < 0) continue
    // The cut and compression must be affordable together. Lyric coverage
    // can lower both the cost and local gap. Relax by the largest possible
    // coverage, as for the whole-plan compression bound.
    if (vertical && maxLyricLayers !== undefined && rows > 2) {
      const reduction = (scoreVerticalComfort(vertical) - vertical.minimum) * maxLyricLayers / (1 + maxLyricLayers)
      const needed = scoreVerticalGapForBudget(remaining, vertical) - reduction
      one.gap = Math.max(options.gap, needed - 512 * Number.EPSILON * Math.max(1, Math.abs(needed)))
    }
    const cut = header + i
    if (scoreCorePageLowerBound(sources.slice(0, cut), one) <= 1 &&
      scoreCorePageLowerBound(sources.slice(cut), one) <= 1) return true
  }
  return false
}
