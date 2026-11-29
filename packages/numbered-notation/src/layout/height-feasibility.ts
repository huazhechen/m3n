import type { ScoreVerticalSpacing } from './policy.js'
import { scorePageCost } from './quality.js'
import { scorePageCollision, scorePageDistance } from './page-collision.js'
import { scorePageGeometry, type ScorePageGeometry } from './page-geometry.js'
import type { ScorePageBlock } from './geometry.js'
import type { ScoreLineCandidate } from './line-breaking.js'

/** Optimistic pagination of a fixed plan. Optional one-sided ink constraints
 * strengthen the ordinary core/edge floor without requiring exact placement.
 * Every actual page is feasible here; longest fitting prefixes cannot need
 * more pages than the exact plan. */
export function scoreCorePageLowerBound(sources: readonly (ScorePageBlock | (() => ScorePageBlock))[], options: {
  pageHeight: number; margin: number; gap: number; vertical?: ScoreVerticalSpacing; headerGap: number
  directional?: boolean; pageCeiling?: number
  /** Independent proofs aligned to the same row origins after baseline normalization; never cross their ink channels. */
  additionalBounds?: readonly (ScorePageBlock | (() => ScorePageBlock))[]
}): number {
  const {pageHeight,margin,gap,headerGap}=options
  type Prior = { coordinateSpace?: 'unpositioned-core'; bottom: number; music: boolean; scale: number; bottomInk?: ScorePageGeometry['ink']; additional?: { coordinateSpace?: 'unpositioned-core'; bottomInk: ScorePageGeometry['ink'] } }
  let page=1,baseline=0,previous:Prior|undefined
  for(let index=0;index<sources.length;index++) {
    const source=sources[index]!
    const block=typeof source==='function' ? source() : source
    const axis=block.baseline ?? 0,pieces=[...(block.ink ?? []),...(block.boundaryInk ?? [])]
    const directional=options.directional ? block.lowerBoundGeometry : undefined
    let top=directional ? directional.top-axis : Math.min(0,...pieces.map(piece=>piece.top-axis))
    let bottom=directional ? directional.bottom-axis : Math.max(0,...pieces.map(piece=>piece.bottom-axis))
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
      const normalize=(ink:readonly ScorePageGeometry['ink'][number][])=>ink.map(piece=>axis===0 ? piece : ({...piece,top:piece.top-axis,bottom:piece.bottom-axis})).sort((a,b)=>a.left-b.left)
      const topInk=normalize(directional?.topInk ?? block.ink ?? [])
      bottomInk=directional?.bottomInk===directional?.topInk ? topInk : normalize(directional?.bottomInk ?? block.ink ?? [])
      if(previous?.bottomInk && previous.coordinateSpace === directional?.coordinateSpace) {
        const pair=scorePageCollision({ink:previous.bottomInk},{ink:topInk})
        next=Math.max(next,Math.max(first,baseline+scorePageDistance(pair,localGap,-Infinity))+(block.gapBefore ?? 0))
      }
    }
    let additional: Prior['additional']
    if(extra) {
      const normalize=(ink:readonly ScorePageGeometry['ink'][number][])=>ink.map(piece=>extraAxis===0 ? piece : ({...piece,top:piece.top-extraAxis,bottom:piece.bottom-extraAxis})).sort((a,b)=>a.left-b.left)
      const topInk=normalize(extra.topInk)
      additional={coordinateSpace:extra.coordinateSpace,bottomInk:extra.bottomInk===extra.topInk ? topInk : normalize(extra.bottomInk)}
      if(previous?.additional && previous.additional.coordinateSpace===extra.coordinateSpace) {
        const pair=scorePageCollision({ink:previous.additional.bottomInk},{ink:topInk})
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
  directional?: boolean; minimumPages: number; maximumPages: number; musicRows: number
  horizontalCost: number; maximumCost: number
}): boolean {
  const vertical = options.vertical
  if (!vertical || vertical.maximum <= vertical.minimum) return true
  const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(options.maximumCost), Math.abs(options.horizontalCost))
  for (let pages = options.minimumPages; pages <= options.maximumPages; pages++) {
    const budget = options.maximumCost - options.horizontalCost - scorePageCost(pages) + tolerance
    if (budget < 0) continue
    if (pages >= options.musicRows || budget >= 1) return true
    const needed = vertical.comfortable - Math.sqrt(budget) * (vertical.comfortable - vertical.minimum)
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
  const direct = options.minimumPages === options.maximumPages && budget >= 0 && budget < 1 - 1e-10
  const pages = direct ? options.minimumPages : scoreCorePageLowerBound(sources, { ...options, pageCeiling: options.maximumPages })
  return pages <= options.maximumPages && scoreCorePageCostCanWin(sources, { ...options, minimumPages: pages })
}

type Box = ScorePageGeometry
type State = { box: Box; page: number; baseline: number; previous?: State; end?: number }
const box = (block: ScorePageBlock): Box => {
  const geometry = scorePageGeometry(block)
  geometry.ink.sort((a,b)=>a.left-b.left); geometry.sorted = true
  return geometry
}

/** Optimistic feasibility for adjacent-element minimum-gap pagination. For each last row,
 * retain the smallest page index, then the lowest baseline. That state can
 * accommodate every suffix accommodated by another state for the same row.
 * Only adjacent resolved primitives constrain this bound; remote-row ink is
 * checked by the shared exact paginator before accepting a witness.
 * Tail redistribution and gap fitting never change the number of pages. */
export function scorePageFeasibility(candidates: readonly (readonly ScoreLineCandidate[])[],
  blockFor: (start: number, end: number) => ScorePageBlock, headers: readonly ScorePageBlock[],
  options: { pageHeight: number; margin: number; gap: number; vertical?: ScoreVerticalSpacing; headerGap: number; onWitness?: (ends: number[]) => void; witnessCache?: { ends?: number[] } }) {
  const { pageHeight, margin, gap, headerGap } = options
  const tracksWitness=Boolean(options.onWitness || options.witnessCache)
  const boxes = Array<Map<number,Box>|undefined>(candidates.length)
  const rowBox=(start:number,end:number)=>{
    let rows=boxes[start]
    const saved=rows?.get(end)
    if(saved)return saved
    const value=box(blockFor(start,end))
    if(!rows){rows=new Map();boxes[start]=rows}
    rows.set(end,value);return value
  }
  const advance = (item: Box, previous?: State, best?: State, ceiling=Infinity): State | undefined => {
    if (item.bottom - item.top > pageHeight - 2 * margin + 1e-6) return
    let baseline = margin - item.top, page = previous?.page ?? 0
    if (previous) {
      const localGap = options.vertical ? (previous.box.music && item.music ? gap : Math.min(gap, headerGap / .8)) : item.gap ?? gap * previous.box.scale
      const separation = previous.box.music && item.music ? localGap : headerGap
      const pair = previous.box.resolved && item.resolved
        ? scorePageCollision(previous.box, item) : {collision:-Infinity,edge:-Infinity}
      baseline = Math.max(baseline, previous.baseline + previous.box.coreBottom - item.coreTop + separation,
        previous.baseline + scorePageDistance(pair, localGap, -Infinity)) + item.before
      if (baseline + item.bottom > pageHeight - margin + 1e-6) {
        page++; baseline = margin - item.top
      }
    }
    if(page>=ceiling || best && (page>best.page || page===best.page && baseline>=best.baseline))return
    return { box: item, page, baseline }
  }
  let header: State | undefined
  for (const block of headers) {
    header = advance(box(block), header)
    if (!header) return () => false
  }
  const prefixTransitions = new WeakMap<object, WeakMap<Box, State | undefined>>()
  const noHeader = {}
  let cachedTransitions = 0
  const publishWitness = (winner: State | undefined) => {
    if (!tracksWitness) return
    const ends: number[] = []
    for(let state=winner;state?.end!==undefined;state=state.previous)ends.push(state.end)
    ends.reverse()
    if(options.witnessCache)options.witnessCache.ends=ends
    options.onWitness?.(ends)
  }
  return (restricted: readonly (readonly ScoreLineCandidate[])[], ceiling: number): boolean => {
    if (!restricted.length) return false
    // Recheck a prior width's witness against this graph and its current
    // geometry. Reuse the path only, never a page count or feasibility result.
    const cached=options.witnessCache?.ends
    if(cached?.at(-1)===restricted.length) {
      let start=0,prior=header
      for(const end of cached) {
        if(!restricted[start]?.some(row=>row.end===end))break
        const next=advance(rowBox(start,end),prior,undefined,ceiling)
        if(!next)break
        if(tracksWitness){next.previous=prior;next.end=end}
        prior=next;start=end
      }
      if(start===restricted.length){publishWitness(prior);return true}
    }
    // Lawler branches share long fixed prefixes. Their exact pagination is
    // deterministic and independent of the cost/page ceiling being queried.
    let beginning=0,initial=header
    while (beginning<restricted.length && restricted[beginning]!.length===1) {
      const row=restricted[beginning]![0]!,item=rowBox(beginning,row.end),key=initial ?? noHeader
      let peers=prefixTransitions.get(key)
      let next: State | undefined
      if (peers?.has(item)) next=peers.get(item)
      else {
        next=advance(item,initial)
        if (next && tracksWitness) {next.previous=initial;next.end=row.end}
        // Bound retained cache memory, never the number of paths searched.
        if (cachedTransitions<8192) {
          if (!peers) {peers=new WeakMap();prefixTransitions.set(key,peers)}
          peers.set(item,next);cachedTransitions++
        }
      }
      if (!next || next.page>=ceiling) return false
      initial=next;beginning=row.end
    }
    if (beginning===restricted.length) {publishWitness(initial);return true}
    // A cheap feasible witness keeps this candidate alive without building
    // every possible row bound. Failure proves nothing: the full graph below
    // still explores all legal partitions with the original dominance rule.
    let at=beginning,witness=initial
    while(at<restricted.length) {
      const end=Math.max(...restricted[at]!.map(row=>row.end))
      if(!Number.isFinite(end) || end<=at)break
      const next=advance(rowBox(at,end),witness,undefined,ceiling)
      if(!next)break
      if(tracksWitness){next.previous=witness;next.end=end}
      witness=next;at=end
    }
    if(at===restricted.length){publishWitness(witness);return true}
    // Each (start,end) row contributes at most one state, visited in ascending
    // start order. Appending preserves Map insertion order without allocating
    // a Map and a copied values array at every (often unreachable) endpoint.
    const states: Array<State[] | undefined> = []
    for (let start = beginning; start < restricted.length; start++) {
      const previous = start === beginning ? [initial] : states[start]
      if (!previous?.length) continue
      for (const row of restricted[start]!) {
        const item = rowBox(start,row.end)
        let best: State | undefined
        for (const prior of previous) {
          const next = advance(item, prior, best, ceiling)
          if (!next) continue
          if (tracksWitness) { next.previous = prior; next.end = row.end }
          best = next
        }
        if (best) (states[row.end] ??= []).push(best)
      }
      states[start] = undefined
    }
    const winners = states[restricted.length] ?? []
    if (tracksWitness && winners.length) {
      const winner = winners.sort((a,b)=>a.page-b.page || a.baseline-b.baseline)[0]!
      publishWitness(winner)
    }
    return winners.length > 0
  }
}
