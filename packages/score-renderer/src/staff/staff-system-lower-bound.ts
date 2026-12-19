import { scoreInkChannel, scoreLayoutConfig, type ScorePageBlock } from '@m3n/numbered-notation/layout'
import { STAFF_SCALE } from './line-layout.js'
import { moveInk, union, inkBottomAlongX, type Ink } from './layout-svg.js'

/** Positioned music and syllables bound a single staff before relationships
 * and attachments are drawn. Only lyric bottoms can constrain other rows,
 * because complete music may push their baselines farther down. */
export function staffSystemLowerBound(music: readonly Ink[], rules: readonly Ink[],
  rows: ReadonlyMap<number, readonly Ink[]>, attachmentGap: number): ScorePageBlock {
  const scale = STAFF_SCALE, style = scoreLayoutConfig.staff
  const core = union(rules.map(p => ({ left: p.left * scale, right: p.right * scale, top: p.top * scale, bottom: p.bottom * scale })))
  // Relax only the proof geometry to cover composition roundoff; final layout
  // still uses the original operations and coordinates. Shrink x intervals so
  // a bound cannot invent a collision at a rounded horizontal edge.
  const epsilon = 1e-7
  const positioned = (p: Ink): Ink => ({ left: p.left * scale + epsilon, right: p.right * scale - epsilon,
    top: p.top * scale + epsilon, bottom: p.bottom * scale - epsilon })
  const topRules = rules.filter(piece => piece.top * scale === core.top).map(positioned).filter(piece => piece.right > piece.left)
  const bottomRules = rules.filter(piece => piece.bottom * scale === core.bottom).map(positioned).filter(piece => piece.right > piece.left)
  const projection = { scale, xOffset: 0, epsilon }
  const topInk = scoreInkChannel(music, topRules, 'top', projection), bottomInk = scoreInkChannel(music, bottomRules, 'bottom', projection)
  if (rows.size) {
    const lyrics = [...rows.values()].map(pieces => union(pieces))
    const bottom = inkBottomAlongX(music, lyrics, attachmentGap / scale / 2, Math.max(...rules.map(piece => piece.bottom)))
    let baseline = Number.isFinite(bottom) ? bottom : union(music).bottom
    for (const [index, row] of [...rows.keys()].sort((a, b) => a - b).entries()) {
      const pieces = rows.get(row)!, bounds = union(pieces)
      const dy = baseline + (index === 0 ? style.musicLyricGap : style.lyricGap) / scale - bounds.top
      const moved = moveInk(bounds, 0, dy), bound = positioned(moved)
      if (bound.right > bound.left) bottomInk.push(bound)
      baseline = bounds.bottom + dy
    }
  }
  const top = Math.min(core.top, ...topInk.map(p => p.top)), bottom = Math.max(core.bottom, ...bottomInk.map(p => p.bottom))
  return { height: bottom - top, core, lowerBoundGeometry: { top, bottom, topInk, bottomInk } }
}
