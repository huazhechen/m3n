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
  const lowerBound = scoreVisualPageLowerBound(vertical, headers)
  return (blocks: ScorePageBlock[], budget: number, suffix: number) => {
    const cost = lowerBound(blocks, 0, blocks.length, capacity, budget, suffix, true)
    return cost !== Infinity && !(cost > budget + 1e-7)
  }
}

function scoreVisualPageLowerBound(vertical: ScoreVerticalSpacing, headers: number) {
  const links: Link[] = []
  let capacity = 0
  const distance = ({ a, b, pair }: Link, gap: number) => {
    const local = scoreLyricRowGap(gap, vertical, a.layers)
    return scorePageDistance(pair, local, a.coreBottom - b.coreTop + local) + b.before
  }
  function fits(gap: number, suffix: number) {
    let y = headers * (scoreHeaderGap(gap) - scoreHeaderGap(vertical.minimum)) - links[0]!.a.coreTop
    for (const edge of links) {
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
    let height = headers * (scoreHeaderGap(high) - scoreHeaderGap(vertical.minimum)) - links[0]!.a.coreTop
    let slope = headers * (2 / 3)
    let ceiling = high
    for (let i = 0; i < links.length; i++) {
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
      const bottom = i + 1 === links.length ? Math.max(b.bottom, suffix) : b.bottom
      if (height + bottom > capacityLimit && slope > 0)
        ceiling = Math.min(ceiling, high - (height + bottom - capacityLimit) / slope + 1e-8)
    }
    return ceiling
  }
  return (blocks: ScorePageBlock[], first: number, end: number, available: number, budget: number, suffix: number, precedingInk: boolean, pageOrigin = false) => {
    capacity = available
    links.length = 0
    let prior: Channel | undefined
    for (let i = first; i < end; i++) {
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
    let high = vertical.maximum
    if (!fits(vertical.minimum, suffix)) return Infinity
    for (let i = 0; i < 3 && high > vertical.minimum; i++) {
      const next = gapCeiling(high, suffix)
      if (!(next >= vertical.minimum) || high - next < 1e-7) break
      high = next
    }
    // Include every fixed attachment clearance in the distance envelope.
    let fixed = 0
    for (const edge of links) fixed = Math.max(fixed, edge.a.edgeGap, edge.b.edgeGap)
    const clearance = Math.max(fixed, high * scoreLayoutConfig.page.collisionGapRatio)
    let earlier = precedingInk
      ? links[0]!.a.coreTop + Math.max(0, fixed - scoreHeaderGap(vertical.minimum)) : -Infinity
    let loss = 0
    for (const edge of links) {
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
}

/** Prove rejection across every cut, including the greedy header-only page.
 * Omit header height, the turn charge and bottom whitespace from the bound. */
export function twoPageVisualCanWin(blocks: ScorePageBlock[], first: number, latest: number, vertical: ScoreVerticalSpacing, capacity: number, budget: number) {
  const bound = scoreVisualPageLowerBound(vertical, 0)
  // Each span places its first core after at least the ink protrusion on
  // that row. The first page may contain only the header.
  const spanCost = (start: number, end: number, remaining: number, header: boolean) => {
    if (end - start <= 1) return 0
    const geometry = scorePageGeometry(blocks[start]!, true)
    return bound(blocks, start, end, capacity + geometry.top - geometry.coreTop, remaining, -Infinity, header, true)
  }
  const links = blocks.length - first - 2
  const limit = budget * links
  for (let cut = latest; cut > first; cut--) {
    const tail = spanCost(cut, blocks.length, limit, false)
    if (tail > limit + 1e-7) continue
    const head = spanCost(first, cut, limit - tail, first > 0)
    if (!(head + tail > limit + 1e-7)) return true
  }
  // Greedy fallback may break at or within the heading. All visual links
  // then belong to the second page, possibly with earlier header ink.
  const headerOnlyLimit = budget * (links + 1)
  return first > 0 && !(spanCost(first, blocks.length, headerOnlyLimit, first > 1) > headerOnlyLimit + 1e-7)
}
