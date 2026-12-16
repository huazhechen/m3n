import { scoreLayoutConfig } from '../score-layout-config.js'
import { scorePageCollision, scorePageDistance } from './page-collision.js'
import { scorePageGeometry, visualPieces } from './page-geometry.js'
import { scoreVisualInkGapCost } from './ink-separation.js'
import { scoreLyricRowGap } from './lyric-coverage.js'
import { scoreHeaderGap, type ScoreVerticalSpacing } from './policy.js'
import type { ScorePageBlock } from './geometry.js'

function channel(block: ScorePageBlock) {
  const g = scorePageGeometry(block, true)
  if (!g.sorted) { g.ink.sort((a, b) => a.left - b.left); g.sorted = true }
  return { ...g, layers: block.lyricLayers, visual: visualPieces({ block, ...g }) }
}
type Channel = ReturnType<typeof channel>
const channels = new WeakMap<ScorePageBlock, Channel>()
function link(a: Channel, b: Channel) {
  const pair = scorePageCollision(a, b)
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
    let low = vertical.minimum, high = vertical.maximum
    if (!fits(low, suffix)) return false
    // Precision here only affects rejection rate. Never use this gap to render.
    for (let i = 0; i < 9; i++) {
      const mid = (low + high) / 2
      if (fits(mid, suffix)) low = mid
      else high = mid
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
