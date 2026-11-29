import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { staffFixedNoteGeometry, staffPlacementColumns, staffSpacingPositions, staffMinimumAtSpacing, type PreparedMeasure, type StaffPreparation } from './staff-engine.js'
import { staffLineExtras, STAFF_SCALE, type StaffLine } from './line-layout.js'
import { appendStaffGlyphInk, staffMusicSize } from './staff-music-font.js'
import { staffLineInk } from './staff-glyph-primitive.js'
import { element, SvgGeometry, type Ink, type MeasureText, type XmlNode } from './layout-svg.js'
import { staffSystemWrappedText } from './staff-system-text.js'
import { staffLyricDrawing, staffVerseAttributes } from './staff-lyric-drawing.js'
import { staffSystemLowerBound } from './staff-system-lower-bound.js'

type Stencil = { music: {column: number; pieces: Ink[]}[]; labels: {column: number; left: number; top: number; text: string}[]; lyrics: {column: number; left: number; right: number; glyphRight: number; attrs: Record<string,string>; value: string; underlined: boolean}[] }
const stencils = new WeakMap<PreparedMeasure, Stencil>()
function stencilFor(prepared: PreparedMeasure): Stencil {
  const saved = stencils.get(prepared)
  if (saved) return saved
  const columns = staffPlacementColumns(prepared), music: Stencil['music'] = [], labels: Stencil['labels'] = [], lyrics: Stencil['lyrics'] = []
  const space = staffMusicSize() / 4
  const entrySequence = prepared.entries[0]!
  for (let index = 0; index < entrySequence.length; index++) {
    const entry = entrySequence[index]!
    const noteSequence = entry.notes
    for (let at = 0; at < noteSequence.length; at++) {
      const note = noteSequence[at]!
      const pieces: Ink[] = []
      for (const head of note.heads) appendStaffGlyphInk(pieces, note.head, note.size, head.x, head.y + (note.rest && note.dur === 1 ? -space : 0))
      for (const symbol of note.symbols) if (symbol.glyph.startsWith('accidental') || symbol.glyph === 'augmentationDot')
        appendStaffGlyphInk(pieces, symbol.glyph, symbol.size ?? note.size, symbol.x, symbol.y)
      const column = columns[0]![index]![at]!.column
      music.push({column, pieces})
      const child = entry.item.children?.[at] ?? entry.item
      const fixed = staffFixedNoteGeometry(note)
      for (const lyric of child.lyrics) if (lyric.kind !== 'placeholder') lyrics.push({column,
        left:fixed.left,right:fixed.right,glyphRight:fixed.glyph.right,
        attrs:staffVerseAttributes(child,lyric,entry.item.children ? at : undefined),
        value:lyric.kind === 'extender' ? '_' : lyric.text.replaceAll('~',' '),
        underlined:Boolean(lyric.underlined && lyric.kind === 'text')})
    }
    const text = entry.item.event.text
    if (text) labels.push({column: columns[0]![index]![0]!.column, left: staffFixedNoteGeometry(entry.notes[0]!).left,
      top: Math.min(...entry.notes.flatMap(note => note.heads.map(head => 0 + head.y))) - scoreLayoutConfig.staff.engine.attachmentTopGap, text})
  }
  const stencil = {music, labels, lyrics}
  stencils.set(prepared, stencil)
  return stencil
}

/** Reuse immutable heads/accidentals/dots and the exact text emitter. No note
 * models, beam fitting, complete music output or row relations are needed.
 * Missing attachments only weaken this proof. Section insets use the original
 * staged path until their coordinate context is represented here. */
export function staffDirectionProof(line: StaffLine, width: number, spacing: number, equalMeasures: boolean,
  preparation: StaffPreparation, measureText: MeasureText) {
  if (line.measures.some(member => member.measure.melody.some(entry => entry.event.sectionLabel))) return undefined
  const rules: Ink[] = [], music: Ink[] = [], labels: XmlNode[] = [], verses: XmlNode[] = []
  const size = staffMusicSize(), space = size / 4, extras = staffLineExtras(line, equalMeasures)
  // Compiling local glyph offsets regroups additions. Relax before text
  // anchoring too, so roundoff cannot invent a music/description collision.
  const epsilon = 1e-7 + 64 * Number.EPSILON * Math.max(1, Math.abs(width / STAFF_SCALE))
  const inset = line.measures[0]!.inset
  let x = 0
  const memberSequence = line.measures
  for (let index = 0; index < memberSequence.length; index++) {
    const member = memberSequence[index]!
    const prepared = preparation.measure(member.measure, index === 0, false, measureText)
    const target = member.body + (index ? 0 : member.head - inset) + extras[index]!
    const positions = staffSpacingPositions(prepared, spacing, Math.max(0, target - staffMinimumAtSpacing(prepared.metrics, spacing)))
    for (let at = 0; at < 5; at++) rules.push(staffLineInk(x, size + space * at, x + target, size + space * at, space * .1 / 2))
    const stencil = stencilFor(prepared)
    for (const group of stencil.music) {
      const noteX = x + prepared.metrics.start + positions[group.column]!
      for (const piece of group.pieces) {
        const placed = {left: noteX + piece.left + epsilon, right: noteX + piece.right - epsilon, top: piece.top + epsilon, bottom: piece.bottom - epsilon}
        if (placed.right > placed.left && placed.bottom > placed.top) music.push(placed)
      }
    }
    for (const label of stencil.labels) {
      const noteX = x + prepared.metrics.start + positions[label.column]!
      labels.push(staffSystemWrappedText(label.text, noteX + label.left, label.top, 'dir', width / STAFF_SCALE, measureText))
    }
    for (const lyric of stencil.lyrics) {
      const noteX = x + prepared.metrics.start + positions[lyric.column]!
      // Match positionNote and the formal lyric anchor's operation order.
      const cx = ((noteX + lyric.left) + (noteX + lyric.right + lyric.glyphRight)) / 2
      verses.push(element('g',lyric.attrs,[staffLyricDrawing(lyric.value,cx,size * 2 + scoreLayoutConfig.staff.engine.lyricInitialOffset,
        lyric.underlined,measureText,preparation.lyricTexts)]))
    }
    x += target
  }
  const node = element('g', {class: 'system'}, [{tagName:'g',attributes:{class:'staff-line'},children:[],numericInk:rules}, element('g',{class:'staff'},verses), ...labels])
  return staffSystemLowerBound(node, measureText, width, new Set(), preparation.attachmentGap, true, [...rules, ...music], new SvgGeometry(node, measureText, true))
}
