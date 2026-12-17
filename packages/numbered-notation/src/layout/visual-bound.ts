import { scoreLayoutConfig } from '../score-layout-config.js'
import { scoreImmutablePageCollision, scorePageDistance } from './page-collision.js'
import { scorePageGeometry, visualPieces } from './page-geometry.js'
import { scoreVisualInkGapCost } from './ink-separation.js'
import { scoreLyricRowGap } from './lyric-coverage.js'
import { scoreHeaderGap, scoreVerticalComfort, type ScoreVerticalSpacing } from './policy.js'
import type { ScorePageBlock } from './geometry.js'

function channel(block: ScorePageBlock) {
  const g = scorePageGeometry(block, true)
  if (!g.sorted) { g.ink.sort((a, b) => a.left - b.left); g.sorted = true }
  return { ...g, geometry: g, layers: block.lyricLayers, visual: visualPieces({ block, ...g }) }
}
type Channel = ReturnType<typeof channel>
const channels = new WeakMap<ScorePageBlock, Channel>()
function link(a: Channel, b: Channel) {
  const pair = scoreImmutablePageCollision(a.geometry, b.geometry)
  return { a, b, pair }
}
type Link = ReturnType<typeof link>
const pairs = new WeakMap<Channel, WeakMap<Channel, Link>>()

/** Only resolved music rows participate. Bound the common gap from above
 * using necessary adjacent constraints, then bound each baseline distance
 * from above, including any push from earlier rows. Visual loss decreases
 * monotonically with distance. Uncertain plans still get the full fit. */
export function visualPageBound(vertical: ScoreVerticalSpacing, capacity: number, headers: number) {
  const span = scoreVisualPageLowerBound(vertical, headers)
  return (blocks: ScorePageBlock[], budget: number, suffix: number) => {
    const links = pageLinks(blocks, 0)
    const gap = span.upperGap(links, 0, links.length, capacity, suffix)
    if (gap === undefined) return false
    const cost = span.loss(gap, budget, true)
    return cost !== Infinity && !(cost > budget + 1e-7)
  }
}

function pageLinks(blocks: ScorePageBlock[], first: number) {
  const links: Link[] = []
  let prior: Channel | undefined
  for (let i = first; i < blocks.length; i++) {
    const block = blocks[i]!
    let row = channels.get(block)
    if (!row) { row = channel(block); channels.set(block, row) }
    if (prior) {
      let group = pairs.get(prior)
      if (!group) pairs.set(prior, group = new WeakMap())
      let edge = group.get(row)
      if (!edge) { edge = link(prior, row); group.set(row, edge) }
      links.push(edge)
    }
    prior = row
  }
  return links
}

function scoreVisualPageLowerBound(vertical: ScoreVerticalSpacing, headers: number) {
  let links: Link[], first = 0, end = 0, capacity = 0
  const distance = ({ a, b, pair }: Link, gap: number) => {
    const local = scoreLyricRowGap(gap, vertical, a.layers)
    return scorePageDistance(pair, local, a.coreBottom - b.coreTop + local) + b.before
  }
  function fits(gap: number, suffix: number) {
    let y = headers * (scoreHeaderGap(gap) - scoreHeaderGap(vertical.minimum)) - links[first]!.a.coreTop
    for (let i = first; i < end; i++) {
      const edge = links[i]!
      y += distance(edge, gap)
      if (y + edge.b.bottom > capacity + 1e-5) return false
    }
    return y + suffix <= capacity + 1e-5
  }
  const comfort = scoreVerticalComfort(vertical)
  const collisionRatio = scoreLayoutConfig.page.collisionGapRatio
  function gapCeiling(high: number, suffix: number) {
    const capacityLimit = capacity + 1e-5
    // Each adjacent constraint is a maximum of affine functions of the
    // local gap. Lyric clearance is convex on the interval of the search.
    // A supporting line for each prefix gives an upper bound on N.
    let height = headers * (scoreHeaderGap(high) - scoreHeaderGap(vertical.minimum)) - links[first]!.a.coreTop
    let slope = headers * (2 / 3)
    let ceiling = high
    for (let i = first; i < end; i++) {
      const { a, b, pair } = links[i]!
      const layers = a.layers ?? 0
      const initial = 1 / (1 + layers)
      const rate = !layers ? 1 : high <= comfort ? initial
        : (vertical.maximum - scoreLyricRowGap(comfort, vertical, layers)) / (vertical.maximum - comfort)
      const local = scoreLyricRowGap(high, vertical, layers)
      const core = a.coreBottom - b.coreTop + local
      const collision = pair.collision + collisionRatio * local
      if (core >= collision && core >= pair.edge) {
        height += core + b.before
        slope += rate
      } else if (collision >= pair.edge) {
        height += collision + b.before
        slope += collisionRatio * rate
      } else height += pair.edge + b.before
      const bottom = i + 1 === end ? Math.max(b.bottom, suffix) : b.bottom
      if (height + bottom > capacityLimit && slope > 0)
        ceiling = Math.min(ceiling, high - (height + bottom - capacityLimit) / slope + 1e-8)
    }
    return ceiling
  }
  function upperGap(source: Link[], start: number, stop: number, available: number, suffix: number) {
    links = source
    first = start
    end = stop
    capacity = available
    if (end <= first) return vertical.maximum
    let high = vertical.maximum
    if (!fits(vertical.minimum, suffix)) return undefined
    for (let i = 0; i < 3 && high > vertical.minimum; i++) {
      const next = gapCeiling(high, suffix)
      if (!(next >= vertical.minimum) || high - next < 1e-7) break
      high = next
    }
    return high
  }
  function lossAt(high: number, budget: number, precedingInk: boolean, pageOrigin = false) {
    if (end <= first) return 0
    // Include every fixed attachment clearance in the distance envelope.
    let fixed = 0
    for (let i = first; i < end; i++) {
      const { a, b } = links[i]!
      fixed = Math.max(fixed, a.edgeGap, b.edgeGap)
    }
    const clearance = Math.max(fixed, high * scoreLayoutConfig.page.collisionGapRatio)
    let earlier = precedingInk
      ? links[first]!.a.coreTop + Math.max(0, fixed - scoreHeaderGap(vertical.minimum)) : -Infinity
    let loss = 0
    for (let i = first; i < end; i++) {
      const edge = links[i]!
      const { a, b } = edge
      // Earlier ink bottom plus clearance, relative to the previous axis.
      // The header already clears that row's core by 2N/3 >= N/2.
      let upper = Math.max(distance(edge, high), earlier - b.top + b.before)
      if (pageOrigin) upper = Math.max(upper, a.top - b.top + b.before)
      loss += scoreVisualInkGapCost(a.visual, b.visual, upper + 1e-6)
      if (loss > budget + 1e-7) return loss
      earlier = Math.max(earlier, a.bottom + clearance) - distance(edge, vertical.minimum)
    }
    return loss
  }
  return { upperGap, loss: lossAt }
}

/** Prove rejection across every cut, including the greedy header-only page.
 * Omit header height and bottom whitespace from the bound. */
export function twoPageVisualCanWin(blocks: ScorePageBlock[], first: number, latest: number, vertical: ScoreVerticalSpacing, capacity: number, budget: number) {
  const prefix = scoreVisualPageLowerBound(vertical, 0), suffix = scoreVisualPageLowerBound(vertical, 0)
  const page = pageLinks(blocks, first)
  // Each span places its first core after at least the ink protrusion on
  // that row. The first page may contain only the header.
  const upperGap = (span: typeof prefix, start: number, end: number) => {
    const geometry = scorePageGeometry(blocks[start]!, true)
    return span.upperGap(page, start - first, end - first - 1, capacity + geometry.top - geometry.coreTop, -Infinity)
  }
  const links = blocks.length - first - 2
  for (let cut = latest; cut > first; cut--) {
    const limit = (budget - (blocks[cut]!.pageTurnBefore ?? 0)) * links
    if (limit < -1e-7) continue
    const right = upperGap(suffix, cut, blocks.length)
    if (right === undefined) continue
    const left = upperGap(prefix, first, cut)
    if (left === undefined) continue
    // Both spans use the same fitted gap. Even the shorter span cannot use
    // a greater gap than the taller span can accommodate.
    const gap = Math.min(left, right)
    const tail = suffix.loss(gap, limit, false, true)
    if (tail > limit + 1e-7) continue
    const head = prefix.loss(gap, limit - tail, first > 0, true)
    if (!(head + tail > limit + 1e-7)) return true
  }
  // Greedy fallback may break at or within the heading. All visual links
  // then belong to the second page, possibly with earlier header ink.
  const headerOnlyLimit = budget * (links + 1)
  if (!first) return false
  const gap = upperGap(suffix, first, blocks.length)
  return gap !== undefined && !(suffix.loss(gap, headerOnlyLimit, first > 1, true) > headerOnlyLimit + 1e-7)
}
