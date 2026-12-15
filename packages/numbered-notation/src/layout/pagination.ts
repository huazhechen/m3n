import { chooseScorePageTurns } from './turn-pagination.js'
import { scoreLyricRowGap } from './lyric-coverage.js'
import { scoreBottomWhitespace } from './quality.js'
import { scorePageGeometry } from './page-geometry.js'
import { balanceScorePageTail } from './page-tail.js'
import { interpolateScoreCoreGap, scoreVerticalSpacing, scoreHeaderGap, scoreVerticalCost, type ScoreVerticalSpacing } from './policy.js'
import { scoreLayoutConfig } from '../score-layout-config.js'
import { scorePageCollision, scorePageDistance, type ScoreCollision } from './page-collision.js'
import type { ScoreInk, ScorePageBlock, ScoreBlockPosition } from './geometry.js'
export type { ScorePageBlock, ScoreBlockPosition } from './geometry.js'
type ElasticOptions = { pageHeight: number; margin: number; gap: number; maxGap?: number; headerGap?: number; headerGapRatio?: number; vertical?: ScoreVerticalSpacing; pageCeiling?: number; verticalBudget?: number }
type NormalizedBlock={block:ScorePageBlock;axis:number;ink:ScoreInk[];top:number;lower:number;core:{top:number;bottom:number};boundaryInk:ScoreInk[];edgeInk:(ScoreInk & {gap:number})[];edgeGap:number;sortState:{sorted:boolean}}
const normalizedBlocks=new WeakMap<ScorePageBlock,NormalizedBlock>()
// All partitions of a width probe the same exact binary-search gaps.
// Keep immutable header geometry with its owner, never across font tasks.
const fittedHeaders = new WeakMap<ScorePageBlock, Map<number, ScorePageBlock>>()
function fittedBlock(block: ScorePageBlock, gap: number) {
  let variants = fittedHeaders.get(block)
  if (!variants) fittedHeaders.set(block, variants = new Map())
  let value = variants.get(gap)
  if (!value) {
    value = block.atRowGap!(gap)
    variants.set(gap, value)
  }
  return value
}
const immutableCollisions=new WeakMap<ScorePageBlock,WeakMap<ScorePageBlock,ScoreCollision>>()
/** Place measured blocks; elastic pages fit one core parameter after breaking. */
export function paginateScoreBlocks(blocks: readonly ScorePageBlock[], options: {
  pageHeight: number; margin: number; gap: number; elastic?: boolean; maxGap?: number; headerGap?: number; headerGapRatio?: number; vertical?: ScoreVerticalSpacing
}): { positions: ScoreBlockPosition[]; heights: number[]; coreGaps?: number[]; verticalCost?: number; pageTurnCost?: number; bottomWhitespaceCost: number } {
  const { pageHeight, margin, gap } = options
  if (options.elastic) return prepareScorePagination(blocks)(options)
  const capacity = pageHeight - margin * 2
  const groups: { first: number; end: number }[] = []
  let first = 0, occupied = 0
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index]!
    if (!Number.isFinite(block.height) || block.height < 0) throw new Error('谱面块高度必须为非负有限数值。')
    if (block.height > capacity + 1e-6) throw new Error('单个谱行高于页面，请增加版宽或使用连续布局。')
    const separation = index === first ? 0 : gap + (block.gapBefore ?? 0)
    if (occupied + separation + block.height > capacity + 1e-6 && index > first) {
      groups.push({ first, end: index }); first = index; occupied = block.height
    } else occupied += separation + block.height
  }
  if (first < blocks.length) groups.push({ first, end: blocks.length })
  const positions: ScoreBlockPosition[] = [], heights: number[] = [], bottoms: number[] = []
  groups.forEach((group, page) => {
    let top = margin
    for (let index = group.first; index < group.end; index++) {
      if (index > group.first) top += gap + (blocks[index]!.gapBefore ?? 0)
      positions[index] = { page, top }; top += blocks[index]!.height
    }
    bottoms[page] = top
    heights[page] = pageHeight === Infinity ? top + margin : pageHeight
  })
  return { positions, heights, bottomWhitespaceCost: scoreBottomWhitespace(bottoms, pageHeight, margin) }
}

/** Largest shared core parameter that fits; collisions may make height flat. */
export function fitScoreCoreGap(heightAt: (gap: number) => number, capacity: number, minimum = scoreVerticalSpacing().minimum, maximum = scoreVerticalSpacing().maximum): number {
  if (heightAt(minimum) > capacity + 1e-6) throw new Error('最小核心行距下的谱面超出页面。')
  if (heightAt(maximum) <= capacity) return maximum
  let low = minimum, high = maximum
  for (let iteration = 0; iteration < 24; iteration++) {
    const middle = (low + high) / 2
    if (heightAt(middle) <= capacity) low = middle
    else high = middle
  }
  return low
}

/** One immutable horizontal layout: reuse normalized ink and pair constraints
 * across its spacing fit, paged output and continuous/shared-page probes. */
export function prepareScorePagination(sources: readonly (ScorePageBlock | (() => ScorePageBlock))[], policy: { immutableBlocks?:boolean } = {}) {
  const normalize = (block: ScorePageBlock, index: number, dynamic = false) => {
    const saved=policy.immutableBlocks && normalizedBlocks.get(block)
    if(saved)return {block:saved.block,axis:saved.axis,ink:saved.ink,top:saved.top,lower:saved.lower,core:saved.core,boundaryInk:saved.boundaryInk,edgeInk:saved.edgeInk,edgeGap:saved.edgeGap,sortState:saved.sortState,index,dynamic}
    const axis = block.baseline ?? 0
    const geometry = scorePageGeometry(block, Boolean(policy.immutableBlocks))
    const { ink, boundaryInk, edgeInk, edgeGap, top, bottom: lower } = geometry
    const core = { top: geometry.coreTop, bottom: geometry.coreBottom }
    const value={ block, axis, ink, top, lower, core, boundaryInk, edgeInk, edgeGap, sortState:geometry }
    if(policy.immutableBlocks)normalizedBlocks.set(block,value)
    return {block,axis,ink,top,lower,core,boundaryInk,edgeInk,edgeGap,sortState:value.sortState,index,dynamic}
  }
  const blocks = new Array<ScorePageBlock>(sources.length)
  sources.forEach((source, index) => { if (typeof source !== 'function') blocks[index] = source })
  const normalized = blocks.map((block,index)=>normalize(block,index))
  const atIndex = (gap: number, index: number) => {
    let block = blocks[index]
    if (!block) blocks[index] = block = (sources[index] as () => ScorePageBlock)()
    const item = normalized[index] ?? (normalized[index] = normalize(block, index))
    if (!block.atRowGap) return item
    return policy.immutableBlocks ? normalize(fittedBlock(block, gap), index, true) : normalize(block.atRowGap(gap), index, true)
  }
  const atGap = (gap: number) => Array.from({ length: sources.length }, (_, index) => atIndex(gap, index))
  type Placed = typeof normalized[number] & { baseline: number; maxBaseline: number; maxLower: number; maxEdge: number }
  // Cache actual ink overlap constraints while trying different core values.
  // Each pair is measured once; fitting then evaluates scalar maxima only.
  const collisions = new Map<number, Map<number, ScoreCollision>>()
  const collisionDistance = (prior: Placed, item: typeof normalized[number]) => {
    const shared = policy.immutableBlocks ? immutableCollisions.get(prior.block) : undefined
    const known = shared?.get(item.block)
    if (known !== undefined) return known
    // A dynamic header's index can refer to different geometry at every
    // gap. Only the identity of the fitted block is safe across probes.
    let row: Map<number, ScoreCollision> | undefined
    if (!prior.dynamic && !item.dynamic) {
      row = collisions.get(prior.index)
      if (!row) { row = new Map(); collisions.set(prior.index, row) }
      const cached = row.get(item.index)
      if (cached !== undefined) return cached
    }
    if(!prior.sortState.sorted){prior.ink.sort((a,b)=>a.left-b.left);prior.sortState.sorted=true}
    if(!item.sortState.sorted){item.ink.sort((a,b)=>a.left-b.left);item.sortState.sorted=true}
    const distance = scorePageCollision(prior, item)
    row?.set(item.index, distance)
    if (policy.immutableBlocks) {
      const pairs = shared ?? new WeakMap<ScorePageBlock, ScoreCollision>()
      pairs.set(item.block, distance)
      if (!shared) immutableCollisions.set(prior.block, pairs)
    }
    return distance
  }
  return ({ pageHeight, margin, gap, maxGap = gap, headerGap = scoreHeaderGap(gap), headerGapRatio, vertical, pageCeiling, verticalBudget }: ElasticOptions): {positions: ScoreBlockPosition[]; heights: number[]; coreGaps: number[]; verticalCost?: number; pageTurnCost?: number; bottomWhitespaceCost: number} => {
    // Each probe visits a source once and publishes only detached positions.
    // Reuse static placement records between gap probes within this call;
    // dynamic geometry and reentrant pagination retain independent records.
    const placements: Placed[] = []
    const atBaseline = (item: typeof normalized[number], baseline: number, previous?: Placed): Placed => {
      // Bound each operand separately in the same addition order as the
      // collision test. This keeps even floating-point edge contacts exact.
      const maxBaseline = previous ? Math.max(previous.maxBaseline, baseline) : baseline
      const maxLower = previous ? Math.max(previous.maxLower, item.lower) : item.lower
      const maxEdge = previous ? Math.max(previous.maxEdge, item.edgeGap) : item.edgeGap
      const saved = !item.dynamic && placements[item.index]
      if (saved) { saved.baseline = baseline; saved.maxBaseline = maxBaseline; saved.maxLower = maxLower; saved.maxEdge = maxEdge; return saved }
      const placed = { block:item.block,axis:item.axis,ink:item.ink,top:item.top,
        lower:item.lower,core:item.core,boundaryInk:item.boundaryInk,edgeInk:item.edgeInk,edgeGap:item.edgeGap,sortState:item.sortState,index:item.index,dynamic:item.dynamic,baseline,maxBaseline,maxLower,maxEdge }
      if (!item.dynamic) placements[item.index] = placed
      return placed
    }
    for (const item of normalized)
      if (item && item.lower - item.top > pageHeight - margin * 2 + 1e-6) throw new Error('单个谱行高于页面，请增加版宽或使用连续布局。')
    const rowGap = (n: number, block: ScorePageBlock) => vertical && Number.isFinite(pageHeight)
      ? scoreLyricRowGap(n, vertical, block.lyricLayers) : n
    const nextBaseline = (item: typeof normalized[number], placed: Placed[], coreGap: number) => {
      let baseline = margin - item.top
      const previous = placed.at(-1)
      if (previous) {
        // Header adapters and their external clearance follow this same N.
        // Lyrics reduce the starting clearance, while retaining the same page
        // stretch ceiling. Inline sections instead use their fixed core clearance.
        const musicGap = vertical ? rowGap(coreGap, previous.block) : item.block.coreGapBefore ?? interpolateScoreCoreGap(gap, maxGap, coreGap, previous.block.coreGapScale)
        const currentHeaderGap = headerGapRatio === undefined ? headerGap : coreGap * headerGapRatio
        const separation = item.block.core && previous.block.core ? musicGap : currentHeaderGap
        baseline = Math.max(baseline, previous.baseline + previous.core.bottom - item.core.top + separation)
        const clearanceLimit = vertical && Number.isFinite(pageHeight)
          ? Math.max(vertical.maximum, coreGap, headerGapRatio === undefined ? headerGap / .8 : coreGap) * scoreLayoutConfig.page.collisionGapRatio : Infinity
        for (let j = placed.length - 1; j >= 0; j--) {
          const prior = placed[j]!
          if (prior.maxBaseline + (prior.maxLower - item.top + Math.max(clearanceLimit, prior.maxEdge, item.edgeGap)) < baseline - 1e-6) break
          const localGap = vertical ? (prior.block.core && item.block.core ? rowGap(coreGap, prior.block) : (headerGapRatio === undefined ? headerGap / .8 : coreGap)) : item.block.coreGapBefore ?? interpolateScoreCoreGap(gap, maxGap, coreGap, prior.block.coreGapScale)
          // A collision cannot exceed the two complete ink envelopes. Distant
          // rows already clear this upper bound; avoid sweeping their pieces.
          const clearance=Math.max(localGap*scoreLayoutConfig.page.collisionGapRatio,prior.edgeGap,item.edgeGap)
          if(prior.baseline+(prior.lower-item.top+clearance)<=baseline)continue
          const pair = collisionDistance(prior, item)
          baseline = Math.max(baseline, prior.baseline + scorePageDistance(pair, localGap, -Infinity))
        }
        baseline += item.block.gapBefore ?? 0
      }
      return baseline
    }
    if (vertical && Number.isFinite(pageHeight)) {
      // One immutable break plan, one shared N. Natural pagination is
      // monotone in N; refit page membership on every feasibility probe.
      // A fitting probe needs only feasibility. Once a prefix exceeds the
      // minimum page count, no suffix can repair it; publish only final rows.
      let residual = 0
      const arrange = (n: number, maximumPages?: number, publish = true, starts?: readonly number[]) => {
        const positions: ScoreBlockPosition[] = [], heights: number[] = [], bottoms: number[] = []
        let page = 0, current: Placed[] = []
        for (let index = 0; index < sources.length; index++) {
          const item = atIndex(n, index)
          let baseline = nextBaseline(item, current, n)
          if (current.length && (starts?.[page + 1] === index || baseline + item.lower > pageHeight - margin + 1e-6)) {
            if (maximumPages !== undefined && page + 1 >= maximumPages) {
              residual = baseline + item.lower - (pageHeight - margin + 1e-6)
              return undefined
            }
            page++; current = []; baseline = nextBaseline(item, current, n)
          }
          residual = baseline + item.lower - (pageHeight - margin + 1e-6)
          if (baseline + item.lower > pageHeight - margin + 1e-6 || maximumPages !== undefined && page + 1 > maximumPages) return undefined
          // Prefix page counts can only increase as rows are appended. Reject
          // during the minimum probe before constructing any remaining rows.
          if (n === vertical.minimum && pageCeiling !== undefined && page + 1 > pageCeiling)
            throw Object.assign(new Error('谱行超过当前候选页数上限。'), { code: 'M3N_PAGE_BOUND_REJECTED', pageCount: page + 1 })
          if (publish) { positions.push({page, top: baseline - item.axis}); heights[page] = pageHeight; bottoms[page] = Math.max(bottoms[page] ?? margin, baseline + item.lower) }
          current.push(atBaseline(item, baseline, current[current.length - 1]))
        }
        return {positions, heights, bottomWhitespaceCost: scoreBottomWhitespace(bottoms, pageHeight, margin)}
      }
      const minimum = arrange(vertical.minimum)
      if (!minimum) throw new Error('单个谱行无法放入A4页面。')
      const minimumResidual = residual
      const pages = minimum.heights.length
      if (pageCeiling !== undefined && pages > pageCeiling)
        throw Object.assign(new Error('谱行超过当前候选页数上限。'), {code:'M3N_PAGE_BOUND_REJECTED',pageCount:pages})
      let low = vertical.minimum, high = vertical.maximum
      // The one-page link set cannot change. Even the largest remaining
      // gap must pay for the same lyric-adjusted squared deficits.
      let coverage = 0
      if (pages === 1 && verticalBudget !== undefined && Number.isFinite(verticalBudget)) {
        let links = 0
        for (let i = 1; i < blocks.length; i++) if (blocks[i - 1]!.core && blocks[i]!.core) {
          links++
          coverage += 1 / (1 + (blocks[i - 1]!.lyricLayers ?? 0)) ** 2
        }
        coverage /= Math.max(1, links)
      }
      const checkBudget = (upper: number) => {
        if (coverage && scoreVerticalCost(upper, vertical) * coverage > verticalBudget! + 1e-10)
          throw Object.assign(new Error('谱行间距超出排版成本上限。'), { code: 'M3N_PAGE_BOUND_REJECTED', pageCount: 1 })
      }
      if (arrange(high, pages, false)) low = high
      else {
        let feasible = low, infeasible = high
        if (policy.immutableBlocks && sources.length >= 8) {
          // Probe estimates only choose additional exact evaluations. The
          // original 24-step grid is replayed using certified monotone bounds.
          let lowerResidual = minimumResidual, upperResidual = residual
          const resolution = (high - low) / 2 ** 26
          for (let probe = 0; probe < 4 && infeasible - feasible > resolution * 2; probe++) {
            const estimate = feasible + (infeasible - feasible) * -lowerResidual / (upperResidual - lowerResidual)
            if (!Number.isFinite(estimate)) break
            const n = Math.max(feasible + resolution, Math.min(infeasible - resolution, estimate))
            let possible: ReturnType<typeof arrange>
            try { possible = arrange(n, pages, false) }
            catch { break } // Optional probes must not prevent the original fit.
            if (possible) { feasible = n; lowerResidual = residual }
            else { infeasible = n; upperResidual = residual; checkBudget(n) }
          }
        }
        for (let iteration = 0; iteration < 24; iteration++) {
          const middle = (low + high) / 2
          const fits = middle <= feasible || middle < infeasible && Boolean(arrange(middle, pages, false))
          if (fits) low = middle
          else { high = middle; checkBudget(middle) }
        }
      }
      const plan = pages > 1 ? chooseScorePageTurns(blocks, minimum, low, vertical, pageHeight, margin,
        (first, end, n) => {
          const current: Placed[] = []
          let bottom = margin
          for (let i = first; i < end; i++) {
            const item = atIndex(n, i), baseline = nextBaseline(item, current, n)
            bottom = Math.max(bottom, baseline + item.lower)
            if (bottom > pageHeight - margin + 1e-6) return Infinity
            current.push(atBaseline(item, baseline, current[current.length - 1]))
          }
          return bottom
        }) : undefined
      if (plan) low = plan.gap
      const fitted = plan ? arrange(low, pages, true, plan.starts)! : low === vertical.minimum ? minimum : arrange(low)!
      const pageTurnCost = plan?.starts.slice(1).reduce((sum, i) => sum + (blocks[i]!.pageTurnBefore ?? 0), 0) ?? 0
      // Below comfort, each local deficit is the shared deficit divided by
      // (1 + layers). Average squared deficits over actual same-page links.
      let links = 0, sum = 0, previousPage: number | undefined, layers = 0
      const cost = scoreVerticalCost(low, vertical)
      if (cost) for (const item of atGap(low)) {
        if (!item.block.core) { previousPage = undefined; continue }
        const page = fitted.positions[item.index]!.page
        if (previousPage === page) { links++; sum += 1 / (1 + layers) ** 2 }
        previousPage = page
        layers = item.block.lyricLayers ?? 0
      }
      return {...fitted, pageTurnCost, coreGaps: Array<number>(pages).fill(low),
        verticalCost: links ? cost * (sum / links) : 0}
    }
    // Determine membership once using the minimum; fitting never moves a block
    // to another page or changes a line's horizontal layout.
    const groups: { first: number; end: number }[] = []
    let first = 0, placed: Placed[] = []
    const continuousBlocks = atGap(gap)
    continuousBlocks.forEach((item, index) => {
      let baseline = nextBaseline(item, placed, gap)
      if (placed.length && baseline + item.lower > pageHeight - margin + 1e-6) {
        groups.push({ first, end: index }); first = index; placed = []
        baseline = nextBaseline(item, placed, gap)
      }
      if (baseline + item.lower > pageHeight - margin + 1e-6) throw new Error('单个谱行高于页面，请增加版宽或使用连续布局。')
      placed.push(atBaseline(item,baseline,placed[placed.length - 1]))
    })
    if (placed.length) groups.push({ first, end: normalized.length })
    const balanced = balanceScorePageTail(groups, (first, end) => {
      const current: Placed[] = []
      for (let index = first; index < end; index++) {
        const item = continuousBlocks[index]!, baseline = nextBaseline(item, current, gap)
        if (baseline + item.lower > pageHeight - margin + 1e-6) return false
        current.push(atBaseline(item,baseline,current[current.length - 1]))
      }
      return true
    }, (first, end) => blocks.slice(first, end).filter(block => block.core).length,
    index => Boolean(blocks[index - 1]?.core))
    const positions: ScoreBlockPosition[] = [], heights: number[] = [], coreGaps: number[] = [], bottoms: number[] = []
    for (const [page, group] of balanced.entries()) {
      const arrange = (coreGap: number, publish = false) => {
        const current: Placed[] = []
        const currentBlocks = coreGap === gap ? continuousBlocks : atGap(coreGap)
        let bottom = margin
        for (let index = group.first; index < group.end; index++) {
          const item = currentBlocks[index]!, baseline = nextBaseline(item, current, coreGap)
          current.push(atBaseline(item,baseline,current[current.length - 1])); bottom = Math.max(bottom, baseline + item.lower)
          if (publish) positions[index] = { page, top: baseline - item.axis }
        }
        return bottom + margin
      }
      const coreGap = Number.isFinite(pageHeight) && maxGap > gap ? fitScoreCoreGap(arrange, pageHeight, gap, maxGap) : gap
      const height = arrange(coreGap, true)
      bottoms.push(height - margin)
      coreGaps.push(coreGap); heights.push(Number.isFinite(pageHeight) ? pageHeight : height)
    }
    return { positions, heights, coreGaps, bottomWhitespaceCost: scoreBottomWhitespace(bottoms, pageHeight, margin) }
  }
}

/** Every member of a shared page uses one N; remaining height stays at the tail. */
export function fitSharedScorePage(heights: readonly ((gap: number) => number)[], capacity: number, spacing: ScoreVerticalSpacing) {
  const scoreGapAt = (gap: number) => gap * scoreLayoutConfig.scorebook.sharedScoreGapRowRatio
  const heightAt = (gap: number) => heights.reduce((sum,height)=>sum+height(gap),scoreGapAt(gap)*(heights.length-1))
  const coreGap = fitScoreCoreGap(heightAt,capacity,spacing.minimum,spacing.maximum)
  const contentHeight = heightAt(coreGap)
  return {coreGap,scoreGap:scoreGapAt(coreGap),trailingGap:Math.max(0,capacity-contentHeight),usedHeight:capacity}
}
