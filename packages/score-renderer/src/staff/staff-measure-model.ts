import type { StaffEvent, StaffMeasure } from './staff-document.js'
import type { MeasureText } from './layout-svg.js'
import type { StaffLyricText } from './staff-lyric-drawing.js'
import type { StaffGlyph } from './staff-music-font.js'
import type { StaffMeasureMetrics } from './staff-spacing.js'

export type SymbolPlacement = { glyph: StaffGlyph; x: number; y: number; size?: number }
export type Signature = { symbols: SymbolPlacement[]; width: number }
export type Head = { x: number; y: number }
/** Task-local descriptors are finalized during preparation and read by positioning and drawing. */
export type PreparedNote = {
  item: StaffEvent; dur: number; dots: number; size: number; rest: boolean; direction: number; head: StaffGlyph
  attachmentGap: number; heads: Head[]; symbols: SymbolPlacement[]; left: number; after: number; signature: Signature
  graces: Array<{ note: PreparedNote; x: number; slash: boolean; group: number }>; graceWidth: number
}
type PreparedEntry = { item: StaffEvent; notes: PreparedNote[] }
export type PreparedMeasure = { entries: PreparedEntry[][]; metrics: StaffMeasureMetrics; signatures: Signature[]; onsets: number[]; weights: number[]; beams: Array<{ lane: number; indices: number[] }> }
export type StaffPreparation = {
  attachmentGap: number
  lyricAttributes: WeakMap<StaffEvent, Array<Record<string, string>>>
  lyricTexts: Map<string, StaffLyricText>
  measure(measure: StaffMeasure, first: boolean, hasBass: boolean, measureText: MeasureText): PreparedMeasure
}
/** Coordinates and beam state belong to a candidate placement workspace. */
export type StaffNoteAnchor = {
  prepared: PreparedNote; x: number; ys: number[]; headLeft: number; headRight: number; direction: number
  durationEndX?: number
  ledgerLeft?: { count: number; reach: number }; ledgerRight?: { count: number; reach: number }
  stemX: number; stemEnd: number; beam?: StaffBeam
}
export type StaffBeam = { notes: StaffNoteAnchor[]; lane: number }
export type StaffStave = { x: number; y: number; width: number; noteStartX: number }
export type StaffMeasureLayout = {
  prepared: PreparedMeasure; staves: StaffStave[]; entries: Array<Array<{ item: StaffEvent; notes: StaffNoteAnchor[] }>>
  measureText: MeasureText; beams: StaffBeam[]; placementRevision: number; minimum: number; metrics: StaffMeasureMetrics; start: number; endInset: number; measure: StaffMeasure; spacing: number; joinedRepeat: boolean
}
