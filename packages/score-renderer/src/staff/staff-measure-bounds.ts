import { scoreLayoutConfig, scoreHeightEnvelope } from '@m3n/numbered-notation/layout'
import { STAFF_SCALE } from './staff-measure-preparation.js'
import { staffLineInk } from './staff-glyph-primitive.js'
import { staffGlyphMetrics } from './staff-music-font.js'
import { staffMinimumUnpositionedStem } from './staff-engine.js'
import { staffLyricDrawing } from './staff-lyric-drawing.js'
import { staffMusicCentre } from './staff-row-pagination.js'
import type { StaffMeasure } from './staff-document.js'
import type { StaffMeasurementTask } from './staff-measurement-task.js'

/** Fixed noteheads and unexpanded staves bound page edges before horizontal
 * placement. Both caches belong to the immutable measurement task. */
export function staffMeasureLowerEnvelope(measurements: StaffMeasurementTask, item: StaffMeasure) {
  const projected = measurements.document
  const measure = measurements.measure
  const lowerEnvelopes = measurements.lowerEnvelopes
  let saved = lowerEnvelopes.get(item)
  if (saved) return saved
  const rawSize = scoreLayoutConfig.staff.music / STAFF_SCALE, rawSpace = rawSize / 4
  // The painted rules round raw coordinates before adding their stroke.
  // Use that same geometry, including the initial bass origin.
  const half = rawSpace * .1 / 2, bassY = projected.hasBass ? scoreLayoutConfig.staff.engine.initialBassY : 0
  const core = { top: staffLineInk(0, rawSize, 1, rawSize, half).top * STAFF_SCALE,
    bottom: staffLineInk(0, rawSize * 2 + bassY, 1, rawSize * 2 + bassY, half).bottom * STAFF_SCALE }
  let top = core.top, bottom = core.bottom
  let musicTop = core.top, musicBottom = core.bottom
  const directions: { width: number; height: number }[] = []
  const prepared = measurements.preparation.measure(item, true, projected.hasBass, measure)
  prepared.entries.forEach((entries, lane) => {
    // Interstaff avoidance can only move the bass down. Its initial bottom
    // is a lower bound, but its initial top cannot bound the final row top.
    const dy = lane ? scoreLayoutConfig.staff.engine.initialBassY : 0
    for (const entry of entries) for (const note of entry.notes) {
      const glyph = staffGlyphMetrics(note.head, note.size)
      const restShift = note.rest && note.dur === 1 ? -scoreLayoutConfig.staff.music / STAFF_SCALE / 4 : 0
      for (const head of note.heads) {
        if (!lane) top = Math.min(top, (dy + head.y + restShift + glyph.top) * STAFF_SCALE)
        bottom = Math.max(bottom, (dy + head.y + restShift + glyph.bottom) * STAFF_SCALE)
      }
      if (!lane) {
        for (const head of note.heads) {
          musicTop = Math.min(musicTop, (head.y + restShift + glyph.top) * STAFF_SCALE)
          musicBottom = Math.max(musicBottom, (head.y + restShift + glyph.bottom) * STAFF_SCALE)
        }
        if (!note.rest && note.dur > 1) {
          const outer = note.direction === 1 ? Math.min(...note.heads.map(head => head.y)) : Math.max(...note.heads.map(head => head.y))
          const minimum = staffMinimumUnpositionedStem(note.size, note.dur)
          const endpoint = (outer - note.direction * minimum) * STAFF_SCALE
          if (note.direction === 1) musicTop = Math.min(musicTop, endpoint)
          else musicBottom = Math.max(musicBottom, endpoint)
        }
      }
      for (const symbol of note.symbols) {
        if (!symbol.glyph.startsWith('artic') && !lane) {
          const shape = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.size)
          musicTop = Math.min(musicTop, (symbol.y + shape.top) * STAFF_SCALE)
          if (note.rest || note.dur <= 1 || note.direction !== 1 || symbol.glyph.startsWith('accidental') || symbol.glyph === 'augmentationDot')
            musicBottom = Math.max(musicBottom, (symbol.y + shape.bottom) * STAFF_SCALE)
        }
        if (!symbol.glyph.startsWith('accidental') && symbol.glyph !== 'augmentationDot') continue
        const ink = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.size)
        if (!lane) top = Math.min(top, (dy + symbol.y + ink.top) * STAFF_SCALE)
        bottom = Math.max(bottom, (dy + symbol.y + ink.bottom) * STAFF_SCALE)
      }
      // Page-edge envelopes retain the original fixed glyph subset. The
      // separate music extrema also bound every permitted stem and fixed
      // ornament before horizontal placement; an upward-shifted ornament
      // contributes only its top.
    }
  })
  // A visible verse clears at least the last staff rule, even in a
  // shortened ending. Its height is independent of the horizontal origin.
  if (!projected.hasBass) {
    const verses = new Map<number, { top: number; bottom: number }>()
    for (const entry of prepared.entries[0]!) for (let i = 0; i < entry.notes.length; i++) {
      const child = entry.item.children?.[i] ?? entry.item
      for (const lyric of child.lyrics) {
        if (lyric.kind === 'placeholder') continue
        const value = lyric.kind === 'extender' ? '_' : lyric.text.replaceAll('~', ' ')
        if (!value.replace(/[\s\u200B\u2800]/g, '')) continue
        const drawing = staffLyricDrawing(value, 0, 0, Boolean(lyric.underlined && lyric.kind === 'text'),
          measure, measurements.preparation.lyricTexts)
        for (const piece of drawing.numericInk!) {
          if (piece.left >= -1e-7 || piece.right <= 1e-7) continue
          const row = verses.get(lyric.verseIndex)
          if (!row) verses.set(lyric.verseIndex, { top: piece.top, bottom: piece.bottom })
          else { row.top = Math.min(row.top, piece.top); row.bottom = Math.max(row.bottom, piece.bottom) }
        }
      }
    }
    let edge = core.bottom, gap = scoreLayoutConfig.staff.musicLyricGap
    for (const row of verses.values()) {
      edge += gap + (row.bottom - row.top) * STAFF_SCALE
      gap = scoreLayoutConfig.staff.lyricGap
    }
    bottom = Math.max(bottom, edge - 1e-7)
    musicBottom = Math.max(musicBottom, edge - 1e-7)
  }
  saved = scoreHeightEnvelope({ height: bottom, core, ink: [{ left: 0, right: 1, top, bottom }] }, staffMusicCentre,
    [item.melody, item.bass].some(lane => lane.some(event => [event, ...(event.children ?? [])].some(child => child.lyrics.some(lyric => lyric.text.trim())))))
  if (!projected.hasBass) for (const entry of prepared.entries[0]!) {
    const text = entry.item.event.text
    if (!text || /[\t\r\n]/.test(text) || text !== text.trim()) continue
    const metrics = measure(text.trim(), Math.max(scoreLayoutConfig.staff.annotation, scoreLayoutConfig.staff.text) / STAFF_SCALE)
    const note = entry.notes[0]!
    const headLeft = Math.min(...note.heads.map(head => head.x))
    if (metrics.right > metrics.left && metrics.right > 0 && metrics.left < note.after - headLeft - 1e-7)
      directions.push({ width: Math.max(metrics.width, metrics.right - metrics.left) * STAFF_SCALE,
        height: (metrics.ascent + metrics.descent) * STAFF_SCALE })
  }
  // The centered numeral crosses a real staff rule. Its placement clears
  // that rule before moving farther outward around any other music. Keep
  // just that guaranteed one-sided extent before horizontal positioning.
  const tuplets = !projected.hasBass ? prepared.entries[0]!.flatMap(entry => {
    const tuplet = entry.item.event.tuplet
    if (!entry.item.children || !tuplet) return []
    const ratio = tuplet.numbase !== 2 ** Math.floor(Math.log2(tuplet.num))
    const label = ratio ? `${tuplet.num}:${tuplet.numbase}` : String(tuplet.num)
    const metrics = measure(label, scoreLayoutConfig.staff.tupletFontSize / STAFF_SCALE)
    return [{ below: entry.notes.find(note => !note.rest)?.direction === -1,
      height: (metrics.ascent + metrics.descent) * STAFF_SCALE }]
  }) : []
  measurements.fixedMusicExtents.set(item, { top: musicTop, bottom: musicBottom, directions, tuplets })
  lowerEnvelopes.set(item, saved)
  return saved
}
