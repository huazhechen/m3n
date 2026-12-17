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
  const links: Link[] = []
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
  return (blocks: ScorePageBlock[], budget: number, suffix: number) => {
    links.length = 0
    let prior: Channel | undefined
    for (const block of blocks) {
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
    if (!fits(vertical.minimum, suffix)) return false
    for (let i = 0; i < 3 && high > vertical.minimum; i++) {
      const next = gapCeiling(high, suffix)
      if (!(next >= vertical.minimum) || high - next < 1e-7) break
      high = next
    }
    // Include every fixed attachment clearance in the distance envelope.
    let fixed = 0
    for (const edge of links) fixed = Math.max(fixed, edge.a.edgeGap, edge.b.edgeGap)
    const clearance = Math.max(fixed, high * scoreLayoutConfig.page.collisionGapRatio)
    let earlier = links[0]!.a.coreTop + Math.max(0, fixed - scoreHeaderGap(vertical.minimum)), loss = 0
    for (const edge of links) {
      const { a, b } = edge
      // Earlier ink bottom plus clearance, relative to the previous axis.
      // The header already clears that row's core by 2N/3 >= N/2.
      const upper = Math.max(distance(edge, high), earlier - b.top + b.before)
      loss += scoreVisualInkGapCost(a.visual, b.visual, upper + 1e-6)
      if (loss > budget + 1e-7) return false
      earlier = Math.max(earlier, a.bottom + clearance) - distance(edge, vertical.minimum)
    }
    return true
  }
}
