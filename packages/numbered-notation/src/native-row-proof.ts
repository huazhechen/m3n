import { nativeInnerMark, nativeMarkRank, nativeOuterMark } from './native-marks.js'
import { nativeAnnotationTopWitnesses } from './native-annotations.js'
import { nativeTupletShape, nativeTupletClearance } from './native-tuplet.js'
import { weightedNativeCore } from './native-core.js'
import type { NativeMeasure, NativeGlyph } from './native-model.js'
import type { NativeRelation } from './native-layout-model.js'
import type { NativeInk } from './native-ink.js'
import type { TextMeasurer } from './native-measure.js'

export type NativeCoreStencil = {
  lane: string
  columns: {measure: number; column: number; left: number; right: number; top: number; bottom: number}[]
  top: number; bottom: number
}

type ProofColumn = NativeCoreStencil['columns'][number] & {glyphs: readonly NativeGlyph[]; ink: readonly NativeInk[]; lowest?: NativeInk}
// Stencils belong to one immutable projection and spacing floor. Retain local ink
// and musical metadata only; every query still supplies its own coordinates.
const proofColumns = new WeakMap<NativeCoreStencil, ProofColumn[]>()
type TupletIndex = ReadonlyMap<string, readonly NativeRelation[]>
type ProofTuplet = { relation: NativeRelation; first: number; last: number }
const proofTuplets = new WeakMap<NativeCoreStencil, { index: TupletIndex; members: ProofTuplet[] }>()

/** One-sided row proof. Actual brackets and descriptions can move farther up;
 * previous-row lower witnesses remain actual static music primitives. */
export function nativeRowDirectionalProof(measures: NativeMeasure[], stencil: NativeCoreStencil, xs: number[],
  originalCore: {top: number; bottom: number}, originalEdge: {top: number; bottom: number},
  frame: {origin: number; start: number; end: number; pageWidth?: number; margin: number}, measurer: TextMeasurer,
  tupletsByFirst?: ReadonlyMap<string, readonly NativeRelation[]>) {
  const core = {...originalCore}, edge = {...originalEdge}
  const {origin, pageWidth, margin} = frame
  let cached = proofColumns.get(stencil)
  if (!cached) {
    cached = stencil.columns.map(column => {
      const glyphs = measures[column.measure]!.columns[column.column]!.glyphs.filter(glyph => glyph.lane === stencil.lane)
      const ink = glyphs.flatMap(glyph => glyph.musicInk ?? [])
      let lowest: NativeInk | undefined
      for (const piece of ink) if (piece.right > piece.left && piece.bottom > piece.top
        && (!lowest || piece.bottom > lowest.bottom || piece.bottom === lowest.bottom && piece.right - piece.left > lowest.right - lowest.left)) lowest = piece
      return {...column, glyphs, ink, lowest}
    })
    proofColumns.set(stencil, cached)
  }
  const columns = cached
  let proofProfiles: NativeInk[] | undefined
  let tuplets = tupletsByFirst && proofTuplets.get(stencil)
  if (tupletsByFirst && tuplets?.index !== tupletsByFirst) {
    const indices = new Map<string, number>()
    columns.forEach((column, index) => {
      for (const glyph of column.glyphs) indices.set(glyph.id, index)
    })
    const members: ProofTuplet[] = []
    for (const column of columns) for (const glyph of column.glyphs) for (const relation of tupletsByFirst.get(glyph.id) ?? []) {
      const last = indices.get(relation.last.id)
      if (last !== undefined) members.push({ relation, first: indices.get(relation.first.id)!, last })
    }
    tuplets = { index: tupletsByFirst, members }
    proofTuplets.set(stencil, tuplets)
  }
  if (tuplets?.members.length) {
    const obstacles: NativeInk[] = []
    for (let i = 0; i < columns.length; i++) {
      const column = columns[i]!, x = frame.origin + xs[i]!
      for (const piece of column.ink) obstacles.push({...piece, left: x + piece.left, right: x + piece.right})
    }
    const profiles: NativeInk[] = [], epsilon = 1e-7
    for (const { relation, first, last } of tuplets.members) {
      const left = frame.origin + xs[first]!, right = frame.origin + xs[last]!
      const shape = nativeTupletShape(relation.label ?? '', left, right, frame.start, frame.end, measurer)
      const y = nativeTupletClearance(shape, obstacles)
      for (const piece of shape.pieces) if (piece.right - piece.left > epsilon * 2) profiles.push({
        left: piece.left - frame.origin + epsilon, right: piece.right - frame.origin - epsilon,
        top: piece.top + y + epsilon, bottom: 0,
      })
    }
    if (profiles.length) {
      proofProfiles = profiles
      const cells = columns.map((column, index) => ({
        left: index ? (xs[index - 1]! + xs[index]!) / 2 : xs[index]! + column.left,
        right: index + 1 < xs.length ? (xs[index]! + xs[index + 1]!) / 2 : xs[index]! + column.right,
        top: column.top, bottom: column.bottom,
      }))
      const enhanced = weightedNativeCore(cells, profiles)
      if (enhanced) core.top = Math.min(core.top, enhanced.top + epsilon)
    }
  }
  edge.top = Math.min(edge.top, core.top, ...(proofProfiles ?? []).map(piece => piece.top))

  const ink: NativeInk[] = [], music: NativeInk[] = [], outer: NativeInk[] = []
  const glyphs: {glyph: NativeGlyph; x: number}[] = []
  for (const [index, column] of columns.entries()) {
    const x = origin + xs[index]!
    // Static music is visible on both sides of the inter-row gap. Use
    // actual pieces so a narrow accent cannot claim the entire column.
    const inset = 1e-7
    for (const piece of column.ink) if (piece.right - piece.left > 2 * inset && piece.bottom - piece.top > 2 * inset)
      music.push({ top: piece.top + inset, bottom: piece.bottom - inset, left: x + piece.left + inset, right: x + piece.right - inset })
    const lowest = column.lowest
    if (lowest && lowest.right + x > lowest.left + x) ink.push({left: lowest.left + x, right: lowest.right + x, top: lowest.top, bottom: lowest.bottom})
    for (const glyph of column.glyphs) if (glyph.annotations.length || glyph.marks.some(name => !nativeInnerMark(name))) glyphs.push({glyph, x})
  }
  const musicTop = (left: number, right: number) => {
    let top = 0
    for (let index = 0; index < columns.length; index++) {
      const column = columns[index]!
      const x = origin + xs[index]!
      for (const piece of column.ink) if (piece.right + x >= left && piece.left + x <= right
        && piece.right + x > piece.left + x && piece.bottom > piece.top) top = Math.max(top, -piece.top)
    }
    for (const piece of proofProfiles ?? []) if (piece.right + origin >= left && piece.left + origin <= right) top = Math.max(top, -piece.top)
    for (const piece of outer) if (piece.right >= left && piece.left <= right) top = Math.max(top, -piece.top)
    return top
  }
  if (pageWidth !== undefined) {
    const marks = glyphs.flatMap(({ glyph, x }) => glyph.marks.filter(name => !nativeInnerMark(name)).map(name => ({ x, name })))
      .sort((a, b) => nativeMarkRank(a.name) - nativeMarkRank(b.name))
    // The complete model also clears relations, controls and other lanes.
    // Each omitted obstacle can only raise a mark, so use its top only.
    for (const { x, name } of marks) {
      const placed = nativeOuterMark(name, x, pageWidth, margin, measurer, musicTop)
      const epsilon = 1e-7
      if (placed.right - placed.left <= 2 * epsilon || placed.mark.height <= epsilon) continue
      outer.push({ left: placed.left + epsilon, right: placed.right - epsilon, top: placed.mark.top + epsilon, bottom: 0 })
    }
  }
  const labels = pageWidth === undefined ? [] : nativeAnnotationTopWitnesses(glyphs, musicTop, measurer, pageWidth, margin)
  const geometry = {
    ...edge, top: Math.min(edge.top, ...labels.map(piece => piece.top), ...outer.map(piece => piece.top)),
    topInk: [...music, ...labels, ...outer, ...(proofProfiles ?? []).map(piece => ({ ...piece, left: piece.left + origin, right: piece.right + origin }))],
    bottomInk: ink,
  }
  return {coreTop: core.top, geometry}
}
