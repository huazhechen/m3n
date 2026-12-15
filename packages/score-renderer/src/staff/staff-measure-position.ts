import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { ledgerGeometry, staffMusicSize, staffGlyphMetrics } from './staff-music-font.js'
import { staffSpacingPositions } from './staff-spacing.js'
import type { PreparedNote, PreparedMeasure, StaffNoteAnchor, StaffBeam, StaffStave, StaffMeasureLayout } from './staff-measure-model.js'

const style = scoreLayoutConfig.staff
type FixedNoteGeometry = {
  left: number; right: number; top: number; bottom: number
  glyph: ReturnType<typeof staffGlyphMetrics>; ledgers: Array<{ y: number; xs: number[] }>
  vertical?: { y: number; compact: boolean; ys: number[]; stemEnd: number }
}
const fixedNoteGeometry = new WeakMap<PreparedNote, FixedNoteGeometry>()
export function noteGeometry(note: PreparedNote): FixedNoteGeometry {
  let saved = fixedNoteGeometry.get(note)
  if (saved) return saved
  const rows = new Map<number, number[]>()
  if (!note.rest) for (const head of note.heads) {
    const add = (y: number) => {
      const xs = rows.get(y)
      if (xs) xs.push(head.x)
      else rows.set(y, [head.x])
    }
    for (let y = staffMusicSize() - staffMusicSize() / 4; y >= head.y; y -= staffMusicSize() / 4) add(y)
    for (let y = staffMusicSize() * 2 + staffMusicSize() / 4; y <= head.y; y += staffMusicSize() / 4) add(y)
  }
  saved = { left: Math.min(...note.heads.map(h => h.x)), right: Math.max(...note.heads.map(h => h.x)),
    top: Math.min(...note.heads.map(h => h.y)), bottom: Math.max(...note.heads.map(h => h.y)),
    glyph: staffGlyphMetrics(note.head, note.size), ledgers: [...rows].map(([y, xs]) => ({ y, xs })) }
  fixedNoteGeometry.set(note, saved)
  return saved
}
export function positionNote(note: StaffNoteAnchor, x: number, y: number, compact = true) {
  const p = note.prepared, fixed = noteGeometry(p)
  note.ledgerLeft = note.ledgerRight = undefined
  note.x = x; note.direction = p.direction
  note.headLeft = x + fixed.left
  note.headRight = x + fixed.right + fixed.glyph.right
  const mainWidth = fixed.glyph.right
  note.stemX = x + (p.direction === 1 ? mainWidth - (p.size / 4 * 0.05) : (p.size / 4 * 0.05))
  const saved = fixed.vertical
  if (saved && saved.y === y && saved.compact === compact) {
    note.ys = saved.ys; note.stemEnd = saved.stemEnd
    return
  }
  note.ys = p.heads.map(h => y + h.y)
  const outer = p.direction === 1 ? Math.min(...note.ys) : Math.max(...note.ys)
  const space = p.size / 4
  const flagMinimum = space * (2.5 + Math.max(0, Math.log2(p.dur / 8)) * .5)
  const normal = Math.max(style.stemDefaultSpaces * space, flagMinimum)
  note.stemEnd = outer - p.direction * normal
  if (compact && !p.rest) {
    // Retract only the part projecting beyond the staff. Keep ordinary
    // interior stems and all flag requirements; grace stems keep their scale.
    const boundary = y + staffMusicSize() * (p.direction === 1 ? 1 : 2)
    const excess = Math.max(0, p.direction * (boundary - note.stemEnd))
    const minimum = Math.max(style.stemCompactMinimumSpaces * space, flagMinimum)
    note.stemEnd += p.direction * Math.min(normal - minimum, excess)
  }
  // Beaming may change stemEnd later. Retain the original standalone value
  // so every new horizontal placement starts from the same exact anchors.
  fixed.vertical = { y, compact, ys: note.ys, stemEnd: note.stemEnd }
}
const minimumBeamStemLength = (size: number, duration: number) =>
  (size / 4) * Math.max(2.5, (Math.log2(duration / 4) - 1) * .7 + .4 + 1)
/** Both compact standalone stems and every beam retain at least this extent. */
export const staffMinimumUnpositionedStem = (size: number, duration: number) =>
  Math.min(size / 4 * style.stemCompactMinimumSpaces, minimumBeamStemLength(size, duration))

const beamStructures = new WeakMap<StaffBeam, { levels: number; segments: { level: number; start: number; end: number }[] }>()
export function beamStructure(beam: StaffBeam) {
  let saved = beamStructures.get(beam)
  if (saved) return saved
  const levels = beam.notes.map(note => Math.log2(note.prepared.dur / 4))
  const maximum = Math.max(...levels), segments: { level: number; start: number; end: number }[] = []
  for (let level = 1; level <= maximum; level++) {
    let index = 0
    while (index < levels.length) {
      if (levels[index]! < level) { index++; continue }
      const start = index++
      while (index < levels.length && levels[index]! >= level) index++
      segments.push({ level, start, end: index - 1 })
    }
  }
  saved = { levels: maximum, segments }; beamStructures.set(beam, saved)
  return saved
}
export function positionBeam(beam: StaffBeam) {
  const first = beam.notes[0]!, last = beam.notes.at(-1)!, direction = first.direction
  const dx = last.stemX - first.stemX
  const slope = dx ? Math.max(-0.2, Math.min(0.2, (last.stemEnd - first.stemEnd) / dx)) : 0
  // Keep the individually permitted stem lengths on average. Requiring that full length
  // at every extreme of a leap makes all the other stems needlessly long.
  let origin = beam.notes.reduce((sum, note) => sum + note.stemEnd - slope * (note.stemX - first.stemX), 0) / beam.notes.length
  for (const note of beam.notes) {
    const minimum = minimumBeamStemLength(note.prepared.size, note.prepared.dur)
    const outer = direction === 1 ? Math.min(...note.ys) : Math.max(...note.ys)
    const required = outer - direction * minimum - slope * (note.stemX - first.stemX)
    origin = direction === 1 ? Math.min(origin, required) : Math.max(origin, required)
  }
  // Fixed note ink can project into a neighboring beam segment. Solve the
  // whole group's beam envelope against those glyphs, in either direction.
  const space = first.prepared.size / 4
  const levels = beamStructure(beam).levels
  const inward = ((levels - 1) * .7 + .4) * space
  for (const note of beam.notes) for (const symbol of note.prepared.symbols) {
    if (!symbol.glyph.startsWith('accidental') && symbol.glyph !== 'augmentationDot') continue
    const ink = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.prepared.size)
    const left = Math.max(first.stemX, note.x + symbol.x + ink.left)
    const right = Math.min(last.stemX, note.x + symbol.x + ink.right)
    if (right <= left) continue
    const offsets = [slope * (left - first.stemX), slope * (right - first.stemX)]
    const y = note.ys[0]! - note.prepared.heads[0]!.y + symbol.y
    const required = direction === 1
      ? y + ink.top - space * .25 - inward - Math.max(...offsets)
      : y + ink.bottom + space * .25 + inward - Math.min(...offsets)
    origin = direction === 1 ? Math.min(origin, required) : Math.max(origin, required)
  }
  for (const note of beam.notes) note.stemEnd = origin + slope * (note.stemX - first.stemX)
}
type NoteColumns = { column: number; endColumn: number; before: number; fraction: number }
const placementColumns = new WeakMap<PreparedMeasure, NoteColumns[][][]>()
export function noteColumns(prepared: PreparedMeasure): NoteColumns[][][] {
  const cached = placementColumns.get(prepared)
  if (cached) return cached
  const duration = Math.max(0, ...prepared.entries.flatMap(lane => lane.map(entry => entry.item.onset + entry.item.beats)))
  const columns = prepared.entries.map(lane => lane.map(entry => entry.notes.map((_, i) => {
    const onset = entry.item.children ? entry.item.onset + i * entry.item.beats / entry.notes.length : entry.item.onset
    const column = prepared.onsets.findIndex(value => Math.abs(value - onset) < 1e-7)
    const beat = onset + entry.item.beats / entry.notes.length
    const endColumn = prepared.onsets.findIndex(onset => onset >= beat - 1e-7)
    const before = endColumn < 0 ? prepared.onsets.length - 1 : endColumn - 1
    const endBeat = endColumn < 0 ? duration : prepared.onsets[endColumn]!
    const fraction = endColumn === 0 ? 0 : Math.min(1, Math.max(0, (beat - prepared.onsets[before]!) / (endBeat - prepared.onsets[before]! || 1)))
    return { column, endColumn, before, fraction }
  })))
  placementColumns.set(prepared, columns)
  return columns
}
// Column identities and anchor objects are fixed for a placement workspace;
// widths, spacing and the referenced stave's vertical origin stay live.
const placementPrograms = new WeakMap<StaffMeasureLayout, Array<NoteColumns & { note: StaffNoteAnchor; stave: StaffStave }>>()
function staffPlacementProgram(model: StaffMeasureLayout) {
  let program = placementPrograms.get(model)
  if (program) return program
  program = []
  const columns = noteColumns(model.prepared)
  model.entries.forEach((entries, lane) => entries.forEach((entry, index) => entry.notes.forEach((note, slot) => {
    program!.push({ ...columns[lane]![index]![slot]!, note, stave: model.staves[lane]! })
  })))
  placementPrograms.set(model, program)
  return program
}
/** Position the original exact anchors without painting their SVG tree. */
export function positionStaffMeasure(model: StaffMeasureLayout, width: number, x: number): number[] {
  model.placementRevision++
  const { prepared } = model
  const extra = Math.max(0, width - model.minimum)
  const localPositions = staffSpacingPositions(prepared, model.spacing, extra)
  {
    const positions = localPositions.map(position => x + model.start + position)
    const staveSequence = model.staves
    for (let lane = 0; lane < staveSequence.length; lane++) {
      const stave = staveSequence[lane]!
      stave.x = x; stave.width = width; stave.noteStartX = x + model.start
    }
    let previous: StaffNoteAnchor | undefined
    for (const { note, stave, column, endColumn, before, fraction } of staffPlacementProgram(model)) {
      positionNote(note, positions[column]!, stave.y)
      const side = model.metrics.columns[column]!.ledgerSide
      if (previous && side && side === model.metrics.columns[column - 1]?.ledgerSide) {
        const space = staffMusicSize() / 4
        const reach = (note.headLeft - previous.headRight - ledgerGeometry.gap * space) / 2
        if (reach < ledgerGeometry.reach * space) {
          // Simple heads enumerate ledgers from the staff outwards. Shorten
          // only the shared levels, retaining the outer rules at full length.
          const count = Math.min(noteGeometry(previous.prepared).ledgers.length, noteGeometry(note.prepared).ledgers.length)
          previous.ledgerRight = note.ledgerLeft = { count, reach: Math.max(ledgerGeometry.minimumReach * space, reach) }
        }
      }
      previous = note
      const end = endColumn < 0 ? x + width - model.endInset : positions[endColumn]!
      const time = endColumn === 0 ? positions[0]! : positions[before]! + (end - positions[before]!) * fraction
      note.durationEndX = Math.max(note.headRight, time - staffMusicSize() / 8)
    }
    model.beams.forEach(positionBeam)
  }

  return localPositions
}
