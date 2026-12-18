import type { ScoreVerticalSpacing } from './policy.js'
import { scorePageCost } from './quality.js'
import { scorePageCollision, scorePageDistance, type ScoreCollision } from './page-collision.js'
import type { ScorePageGeometry } from './page-geometry.js'
import { sortedScorePageInk } from './page-geometry.js'
import type { ScorePageBlock } from './geometry.js'

// Only adapters holding immutable proof geometry opt in. Keep horizontal
// sorting and pair separation independent of the vertical gap being tested.
type Ink = ScorePageGeometry['ink']
const pairs = new WeakMap<Ink, WeakMap<Ink, ScoreCollision>>()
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

type CorePageGeometry = {
  top: number; bottom: number; axis: number
  music: boolean; scale: number; coordinateSpace?: 'unpositioned-core'
  topInk?: Ink; bottomInk?: Ink
}
type BlockSource = ScorePageBlock | (() => ScorePageBlock)
type CorePageOptions = {
  pageHeight: number; margin: number; gap: number; vertical?: ScoreVerticalSpacing; headerGap: number
  immutableBlocks?: boolean; directional?: boolean; pageCeiling?: number
  /** Independent proofs aligned to the same row origins after baseline normalization; never cross their ink channels. */
  additionalBounds?: readonly BlockSource[]
}
const blockGeometry = new WeakMap<ScorePageBlock, { simple?: CorePageGeometry; directional?: CorePageGeometry }>()
// A row appears in many overlapping spans and at several gaps. Its immutable
// geometry is independent of those probes and of the other proof channel.
function corePageGeometry(block: ScorePageBlock, directional?: boolean, immutable?: boolean): CorePageGeometry {
  const key = directional ? 'directional' : 'simple'
  let variants = immutable ? blockGeometry.get(block) : undefined
  if (variants?.[key]) return variants[key]
  const axis = block.baseline ?? 0
  const bound = directional ? block.lowerBoundGeometry : undefined
  let top = bound ? bound.top - axis : 0
  let bottom = bound ? bound.bottom - axis : 0
  if (!bound) {
    for (const piece of block.ink ?? []) {
      top = Math.min(top, piece.top - axis)
      bottom = Math.max(bottom, piece.bottom - axis)
    }
    for (const piece of block.boundaryInk ?? []) {
      top = Math.min(top, piece.top - axis)
      bottom = Math.max(bottom, piece.bottom - axis)
    }
  }
  const topInk = directional && (bound || block.resolvedInk)
    ? sortedScorePageInk(bound?.topInk ?? block.ink ?? [], axis, immutable) : undefined
  const bottomInk = topInk && (bound?.bottomInk === bound?.topInk
    ? topInk : sortedScorePageInk(bound?.bottomInk ?? block.ink ?? [], axis, immutable))
  const geometry = { top, bottom, axis, music: Boolean(block.core),
    scale: block.coreGapScale ?? 1, coordinateSpace: bound?.coordinateSpace, topInk, bottomInk }
  if (immutable) {
    if (!variants) { variants = {}; blockGeometry.set(block, variants) }
    variants[key] = geometry
  }
  return geometry
}

/** Optimistic pagination of a fixed plan. Optional one-sided ink constraints
 * strengthen the ordinary core/edge floor without requiring exact placement.
 * Every actual page is feasible here; longest fitting prefixes cannot need
 * more pages than the exact plan. */
export function scoreCorePageLowerBound(sources: readonly BlockSource[], options: CorePageOptions): number {
  return scoreCorePageLowerBoundRange(sources, options, 0, sources.length)
}

type CorePageState = { page: number; baseline: number; previousBottom: number; previous: CorePageGeometry | undefined }

/** Consecutive partitions can reuse the placement of their common prefix.
 * Its optimistic page breaks depend only on immutable rows and page settings. */
export function prepareScoreCorePageLowerBound(headers: readonly ScorePageBlock[], options: Omit<CorePageOptions, 'pageCeiling' | 'additionalBounds'>,
  rowAt: (start: number, end: number) => ScorePageBlock) {
  const states: CorePageState[] = []
  const previousEnds: number[] = []
  let valid = 0, validHeaders = 0
  return (ends: readonly number[], pageCeiling?: number) => {
    let common = 0
    while (common < valid && common < ends.length && ends[common] === previousEnds[common]) common++
    const start = validHeaders + common
    const prior = states[start - 1]
    if (prior && pageCeiling !== undefined && prior.page > pageCeiling) return pageCeiling + 1
    valid = common
    return scanCorePages(index => {
      if (index < headers.length) return headers[index]!
      const row = index - headers.length
      return rowAt(ends[row - 1] ?? 0, ends[row]!)
    }, options, prior ? start : 0, headers.length + ends.length, pageCeiling, prior, (index, page, baseline, previousBottom, previous) => {
      const saved = states[index]
      if (saved) { saved.page = page; saved.baseline = baseline; saved.previousBottom = previousBottom; saved.previous = previous }
      else states[index] = { page, baseline, previousBottom, previous }
      if (index < headers.length) validHeaders = index + 1
      else {
        previousEnds[valid] = ends[valid]!
        valid++
      }
    })
  }
}

function scoreCorePageLowerBoundRange(
  sources: readonly BlockSource[], options: CorePageOptions, start: number, end: number,
): number {
  return scanCorePages(index => sources[index]!, options, start, end, options.pageCeiling)
}

function scanCorePages(at: (index: number) => BlockSource, options: CorePageOptions, start: number, end: number, pageCeiling?: number,
  prior?: CorePageState, save?: (index: number, page: number, baseline: number, previousBottom: number, previous: CorePageGeometry) => void): number {
  const {pageHeight,margin,gap,headerGap}=options
  let {page=1, baseline=0, previousBottom=0, previous} = prior ?? {}
  let previousAdditional: CorePageGeometry | undefined
  for(let index=start;index<end;index++) {
    const source=at(index)
    const block=typeof source==='function' ? source() : source
    const geometry = corePageGeometry(block, options.directional, options.immutableBlocks)
    let { top, bottom } = geometry
    const extraSource=options.directional ? options.additionalBounds?.[index] : undefined
    const extraBlock=typeof extraSource==='function' ? extraSource() : extraSource
    const additional = extraBlock?.lowerBoundGeometry ? corePageGeometry(extraBlock, true, options.immutableBlocks) : undefined
    if(additional){top=Math.min(top,additional.top);bottom=Math.max(bottom,additional.bottom)}
    if(bottom-top>pageHeight-2*margin+1e-6)return Infinity
    // Some lower-bound ink is computed lazily and strengthens the same
    // core after a plain probe. Read its current coordinates in either mode.
    const coreTop=block.core ? block.core.top - geometry.axis : top
    const first=margin-top
    const music=geometry.music
    const localGap=options.vertical ? gap : block.coreGapBefore ?? gap*(previous?.scale ?? 1)
    let next=previous ? Math.max(first,baseline+previousBottom-coreTop+(previous.music && music ? localGap : headerGap))+(block.gapBefore ?? 0) : first
    if(previous?.bottomInk && geometry.topInk && previous.coordinateSpace === geometry.coordinateSpace) {
      const pair=collision(previous.bottomInk, geometry.topInk, options.immutableBlocks)
      next=Math.max(next,Math.max(first,baseline+scorePageDistance(pair,localGap,-Infinity))+(block.gapBefore ?? 0))
    }
    if(previousAdditional && additional && previousAdditional.coordinateSpace === additional.coordinateSpace) {
      const pair=collision(previousAdditional.bottomInk!, additional.topInk!, options.immutableBlocks)
      next=Math.max(next,Math.max(first,baseline+scorePageDistance(pair,localGap,-Infinity))+(block.gapBefore ?? 0))
    }
    if(previous && next+bottom>pageHeight-margin+1e-6){page++;baseline=first}else baseline=next
    if(pageCeiling!==undefined && page>pageCeiling)return page
    previous=geometry
    previousBottom=block.core ? block.core.bottom - geometry.axis : bottom
    previousAdditional=additional
    save?.(index, page, baseline, previousBottom, previous)
  }
  return end > start || prior ? page : 0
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

/** Page floors already proved at the minimum gap need only a cost check.
 * More pages cannot decrease the paper cost, and all omitted losses are nonnegative. */
export function scorePageFloorCanWin(minimumPages: number, maximumPages: number, horizontalCost: number, maximumCost: number) {
  if (minimumPages > maximumPages) return false
  const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(maximumCost), Math.abs(horizontalCost))
  return maximumCost - horizontalCost - scorePageCost(minimumPages) + tolerance >= 0
}

type ScoreCorePageBudget = Parameters<typeof scoreCorePageLowerBound>[1] & {
  minimumPages: number; maximumPages: number; musicRows: number
  horizontalCost: number; maximumCost: number; maxLyricLayers?: number
}

export function scoreCorePageCostCanWin(sources: Parameters<typeof scoreCorePageLowerBound>[0], options: ScoreCorePageBudget): boolean {
  const vertical = options.vertical
  if (!vertical || vertical.maximum <= vertical.minimum) return true
  return scoreCorePagePlanCanWin(sources, options)
}

/** Geometry proves page feasibility at the hard spacing floor. Final visual
 * clearance scoring runs after the paginator resolves the row ink. */
export function scoreCorePagePlanCanWin(sources: Parameters<typeof scoreCorePageLowerBound>[0], options: ScoreCorePageBudget): boolean {
  const pages = scoreCorePageLowerBound(sources, { ...options, gap: options.vertical?.minimum ?? options.gap, pageCeiling: options.maximumPages })
  return scorePageFloorCanWin(Math.max(pages, options.minimumPages), options.maximumPages, options.horizontalCost, options.maximumCost)
}

/** A two-page plan must have a cut whose two spans fit independently.
 * A header-only first page is possible under greedy fallback, so include
 * the cut before the first music row as well. Only check affordable cuts. */
export function scoreTwoPageTurnCanWin(sources: Parameters<typeof scoreCorePageLowerBound>[0],
  options: Parameters<typeof scoreCorePageLowerBound>[1], rows: number,
  turnAt: (index: number) => number | undefined, horizontal: number, maximum: number, maxLyricLayers?: number) {
  void maxLyricLayers
  const budget = maximum - horizontal - scorePageCost(2)
    + 512 * Number.EPSILON * Math.max(1, Math.abs(maximum), Math.abs(horizontal))
  if (budget < 0) return false
  const header = sources.length - rows
  if (header > 1) return true
  const one = { ...options, gap: options.vertical?.minimum ?? options.gap, pageCeiling: 1 }
  const stable = options.immutableBlocks ? sources.map(source => {
    if (typeof source !== 'function') return source
    let block: ScorePageBlock | undefined
    return () => block ??= source()
  }) : sources
  let fittingPrefix = 0, failingPrefix = sources.length + 1
  // A balanced cut is more likely to fit both pages. Still visit every
  // legal cut, including a possible header-only first page.
  for (let offset = 0; offset < rows; offset++) {
    const i = Math.floor(rows / 2) + (offset % 2 ? -(offset + 1) / 2 : offset / 2)
    if (!header && !i) continue
    const remaining = budget - (turnAt(i) ?? 0)
    if (remaining < 0) continue
    // Ink contours are resolved in the exact paginator and cannot be priced
    // by this geometry-only cut bound.
    const cut = header + i
    if (options.immutableBlocks && !options.additionalBounds) {
      if (cut >= failingPrefix) continue
      if (cut > fittingPrefix) {
        if (scoreCorePageLowerBoundRange(stable, one, 0, cut) > 1) {
          failingPrefix = cut
          continue
        }
        fittingPrefix = cut
      }
      if (scoreCorePageLowerBoundRange(stable, one, cut, stable.length) <= 1) return true
    } else if (scoreCorePageLowerBound(stable.slice(0, cut), one) <= 1 &&
      scoreCorePageLowerBound(stable.slice(cut), one) <= 1) return true
  }
  return false
}
