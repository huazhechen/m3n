import { staffMusicSize, staffGlyphMetrics } from './staff-music-font.js'
import type { PreparedNote } from './staff-measure-model.js'

/** Ports sit just outside the head vertically. Single heads may use their
 * upper/lower shoulder; only symbols crossing that height extend the port.
 * This descriptor is shared by spacing reservations and final drawing. */
// Stem direction uses upward-positive notation; screen y increases downward.
// The opposite side of the stem therefore has the same numeric sign.
export function staffTiePorts(note: PreparedNote, index: number, direction = note.direction) {
  const head = note.heads[index]!, glyph = staffGlyphMetrics(note.head, note.size), space = staffMusicSize() / 4
  const inset = note.heads.length === 1 ? (glyph.right - glyph.left) * .2 : -space * .1
  const y = head.y + (direction < 0 ? glyph.top - space * .2 : glyph.bottom + space * .2)
  let start = head.x + glyph.right - inset, end = head.x + glyph.left + inset
  // A shoulder on the stem side is not free even when the head itself clears
  // the port vertically. Keep that endpoint outside the stem's x footprint.
  if (note.dur > 1 && direction === -note.direction) {
    if (note.direction === 1) start = Math.max(start, head.x + glyph.right + space * .1)
    else end = Math.min(end, head.x + glyph.left - space * .1)
  }
  for (const symbol of note.symbols) {
    const ink = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.size)
    if (symbol.y + ink.bottom < y - space * .12 || symbol.y + ink.top > y + space * .12) continue
    start = Math.max(start, symbol.x + ink.right + space * .1)
    end = Math.min(end, symbol.x + ink.left - space * .1)
  }
  if (note.graces.length || note.signature.width)
    end = Math.min(end, -note.left + note.signature.width + note.graceWidth - space * .1)
  return { start, end, y }
}

