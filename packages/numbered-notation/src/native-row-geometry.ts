import { ScoreLyricCoverage, visibleScoreLyric } from './layout/lyric-coverage.js'
import { nativeRowDirectionalProof, type NativeCoreStencil } from './native-row-proof.js'
import { isNativeMeasureNumber } from './native-system-labels.js'
import { cloneNativeProjection, type NativeMeasure } from './native-model.js'
import { placeNativeLyrics, nativeLyricPieces, prepareNativeLyricText } from './native-lyrics.js'
import { cacheNativeHorizontal, nativeCoreHorizontalCoordinates, nativeCoreHorizontalIsAffine, nativeHorizontalSpacing, placeNativeCoreHorizontal, type NativeHorizontalTemplates } from './native-horizontal.js'
import type { NativeSystem, NativeRelation } from './native-layout-model.js'
import type { LyricRowData } from './lyrics.js'
import type { NativeInk } from './native-ink.js'
import type { TextMeasurer } from './native-measure.js'
import { nativeLanePieces, placeNativeLanes } from './native-lanes.js'
import { nativeCoreInkBox, nativeSystemCore } from './native-core.js'
import { nativeSvgPieces } from './native-ink.js'
import { nativeVoiceConnectorSvg } from './native-voice-connector.js'
import type { ScorePageBlock } from './layout/pagination.js'

/** Consume the same placed primitives as drawing. No independently measured
 * final heights: row-wide lyric baselines and dynamic relations are resolved. */
export function nativeRowGeometry(system: NativeSystem, measurer: TextMeasurer, margin: number): ScorePageBlock {
  const height = placeNativeLanes(system), pieces = nativeLanePieces(system, measurer)
  const core = nativeSystemCore(system, measurer) ?? { top: 0, bottom: height }
  const primitives = system.lanes.flatMap(lane => (pieces.get(lane.id) ?? []).map(piece => ({ left:piece.left,right:piece.right,
    top: piece.top + lane.y, bottom: piece.bottom + lane.y })))
  primitives.push(...nativeSvgPieces(nativeVoiceConnectorSvg(system, margin, measurer), measurer))
  const ink = primitives
  // Visibility controls painting only. Reserve identical page bounds so toggling
  // measure numbers cannot change pagination or automatic width selection.
  const boundaryInk = (system.decorationLayout ?? []).filter(isNativeMeasureNumber)
    .flatMap(item => {
      const y = system.lanes.find(lane => lane.id === item.lane)!.y
      return (item.ink ?? nativeSvgPieces(item.svg, measurer)).map(piece => ({ ...piece, top: piece.top + y, bottom: piece.bottom + y }))
    })
  const coverage = new ScoreLyricCoverage()
  const bottom = system.lanes.at(-1)?.id
  for (const measure of system.measures) {
    coverage.startMeasure(measure.start)
    for (const column of measure.columns) for (const glyph of column.glyphs) {
      if (glyph.lane !== bottom) continue
      let layers = 0
      for (const row of glyph.lyrics.values()) if (row.annotation || row.texts.some(visibleScoreLyric)) layers++
      coverage.anchor(column.x, layers)
    }
    coverage.endMeasure(measure.end)
  }
  return { lyricLayers: coverage.effectiveLayers, resolvedInk: true, height, baseline: system.lanes[0]?.y ?? 0, core, ink, boundaryInk,
    coreGapBefore: system.measures[0]?.coreGapBefore,
    coreGapScale: 1 }
}

type CoreStencil = NativeCoreStencil & { hasLyrics: boolean }

const coreStencils = new WeakMap<NativeHorizontalTemplates, Map<string, CoreStencil | null>>()
function coreStencil(measures: NativeMeasure[], templates?: NativeHorizontalTemplates): CoreStencil | undefined {
  const cacheable = templates && measures.every(measure => !measure.continuation && measure.lastFragment)
  const key = cacheable ? measures.map(measure => measure.id).join(':') : undefined
  let cache = cacheable ? coreStencils.get(templates) : undefined
  if (key !== undefined && cache?.has(key)) return cache.get(key) ?? undefined
  const glyphs = measures.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
  const lanes = [...new Set(glyphs.map(glyph => glyph.lane))].sort((a,b) => a === 'melody' ? -1 : b === 'melody' ? 1 : a === 'bass' ? 1 : b === 'bass' ? -1 : a.localeCompare(b))
  const members = glyphs.filter(glyph => glyph.lane === lanes[0])
  let stencil: CoreStencil | undefined
  if (members.length && members.every(glyph => glyph.coreInk?.length)) {
    const ink = members.flatMap(glyph => glyph.musicInk ?? [])
    stencil = { lane: lanes[0]!, hasLyrics: members.some(glyph => glyph.lyrics.size > 0), top: Math.min(Infinity, ...ink.map(piece => piece.top)), bottom: Math.max(-Infinity, ...ink.map(piece => piece.bottom)),
      columns: measures.flatMap((measure, measureIndex) => measure.columns.flatMap((column, columnIndex) => {
        const boxes = column.glyphs.filter(glyph => glyph.lane === lanes[0]).map(glyph => nativeCoreInkBox(glyph.coreInk!))
        return boxes.length ? [{ measure: measureIndex, column: columnIndex, left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
          top: Math.min(0, ...boxes.map(box => box.top)), bottom: Math.max(0, ...boxes.map(box => box.bottom)) }] : []
      })) }
  }
  if (key !== undefined) {
    if (!cache) { cache = new Map(); coreStencils.set(templates!, cache) }
    cache.set(key, stencil ?? null)
  }
  return stencil
}

type LyricBaselines = Map<string, {data: LyricRowData; baseline: number}[]>
const lyricProofBaselines = new WeakMap<ScorePageBlock, LyricBaselines>()
type LyricProofColumn = {highest?: NativeInk; lyrics: NonNullable<ReturnType<typeof prepareNativeLyricText>>[]}
const lyricProofColumns = new WeakMap<LyricBaselines, WeakMap<CoreStencil, LyricProofColumn[]>>()

/** Both sides are real painted primitives at this row's exact coordinates.
 * Lyric baselines depend on the immutable music bottom and visual verse tiers;
 * preceding curves and annotations do not change them. Omit connecting hyphens
 * and underlines: the first text piece alone is a sufficient bottom witness.
 * Inset by 1e-7 to absorb horizontal addition and lane normalization roundoff. */
function lyricCoreProof(measures: NativeMeasure[], stencil: CoreStencil, xs: number[], origin: number,
  baselines: LyricBaselines, edge: {top: number; bottom: number}, measurer: TextMeasurer) {
  const epsilon = 1e-7
  let prepared = lyricProofColumns.get(baselines)
  if (!prepared) {
    prepared = new WeakMap()
    lyricProofColumns.set(baselines, prepared)
  }
  let columns = prepared.get(stencil)
  if (!columns) {
    columns = stencil.columns.map(column => {
      let highest: NativeInk | undefined
      const lyrics: LyricProofColumn['lyrics'] = []
      for (const glyph of measures[column.measure]!.columns[column.column]!.glyphs) {
        if (glyph.lane !== stencil.lane) continue
        for (const piece of glyph.musicInk ?? []) if (piece.right - piece.left > 2 * epsilon && piece.bottom - piece.top > 2 * epsilon
          && (!highest || piece.top < highest.top)) highest = piece
        for (const entry of baselines.get(glyph.id) ?? []) {
          const text = prepareNativeLyricText(entry.data, entry.baseline, measurer)
          if (text) lyrics.push(text)
        }
      }
      return { highest, lyrics }
    })
    prepared.set(stencil, columns)
  }
  const topInk: NativeInk[] = [], bottomInk: NativeInk[] = []
  for (const [index, column] of columns.entries()) {
    const x = origin + xs[index]!
    for (const text of column.lyrics) {
      const piece = text(x)
      if (piece.right - piece.left > 2 * epsilon && piece.bottom - piece.top > 2 * epsilon)
        bottomInk.push({left: piece.left + epsilon, right: piece.right - epsilon, top: piece.bottom - epsilon, bottom: piece.bottom - epsilon})
    }
    const highest = column.highest
    if (highest) topInk.push({left: highest.left + x + epsilon, right: highest.right + x - epsilon,
      top: highest.top + epsilon, bottom: highest.top + epsilon})
  }
  return {...edge, topInk, bottomInk}
}

/** Optimistic page-feasibility bound. Keep first-lane lyric ink separate
 * from the musical core; retain the shallowest sounding-body top and omit
 * other lanes/attachments. Their real geometry can only require more space. This bound cannot reject a plan
 * made feasible by horizontal interleaving. */
export function nativeRowCoreLowerBound(measures: NativeMeasure[], measurer: TextMeasurer, horizontal?: { pageWidth?: number; margin?: number; x?: number; tupletsByFirst?: ReadonlyMap<string, readonly NativeRelation[]>; width: number; minimumNoteGap?: number; minimumNoteGapFloor?: number; equalMeasures?: boolean }, templates?: NativeHorizontalTemplates, fixedWidth = false, lyricFloor?: ScorePageBlock): ScorePageBlock {
  if (fixedWidth && horizontal) {
    const stencil = coreStencil(measures, templates), lyricEdge = lyricFloor?.ink?.[0]
    // Lyrics do not change the musical core. Reuse their cached edge witness
    // while evaluating the core at this width's exact horizontal positions.
    if (stencil && (!stencil.hasLyrics || lyricEdge)) {
      cacheNativeHorizontal(horizontal, templates)
      const frame = {origin: horizontal.x ?? 0, start: Infinity, end: -Infinity}
      const xs = nativeCoreHorizontalCoordinates(measures, horizontal, horizontal.width, stencil.columns, horizontal.tupletsByFirst ? frame : undefined)
      if (xs) {
        if (xs.every(Number.isFinite)) {
          let width = 0, upper = 0, lower = 0
          for (let index = 0; index < xs.length; index++) {
            const column = stencil.columns[index]!, x = xs[index]!
            const left = index ? (xs[index - 1]! + x) / 2 : x + column.left
            const right = index + 1 < xs.length ? (x + xs[index + 1]!) / 2 : x + column.right
            if (right <= left) continue
            const span = right - left
            upper += column.top * span; lower += column.bottom * span; width += span
          }
          if (width > 0) {
            const core = { top: upper / width, bottom: lower / width }
            const edge = { top: Math.min(core.top, stencil.top, lyricEdge?.top ?? Infinity), bottom: Math.max(core.bottom, stencil.bottom, lyricEdge?.bottom ?? -Infinity) }
            if (horizontal.pageWidth === undefined && !horizontal.tupletsByFirst) {
              const lyrics = lyricFloor && lyricProofBaselines.get(lyricFloor)
              const block = { height: edge.bottom - edge.top, core, ink: [{ left: 0, right: 1, ...edge }],
                coreGapBefore: measures[0]?.coreGapBefore, coreGapScale: 1 }
              if (!lyrics) return block
              let geometry: ScorePageBlock['lowerBoundGeometry']
              return { ...block,
                get lowerBoundGeometry() {
                  return geometry ??= lyricCoreProof(measures, stencil, xs, horizontal.x ?? 0, lyrics, edge, measurer)
                } }
            }
            const proofFrame = {...frame, pageWidth: horizontal.pageWidth, margin: horizontal.margin ?? 0}
            const tupletsByFirst = horizontal.tupletsByFirst
            let directional: ScorePageBlock['lowerBoundGeometry']
            return { height: edge.bottom - edge.top, core, ink: [{ left: 0, right: 1, ...edge }],
              get lowerBoundGeometry() {
                if (!directional) {
                  const proof = nativeRowDirectionalProof(measures, stencil, xs, core, edge, proofFrame, measurer, tupletsByFirst)
                  core.top = proof.coreTop
                  directional = proof.geometry
                }
                return directional
              }, coreGapBefore: measures[0]?.coreGapBefore, coreGapScale: 1 }

          }
        }
      }
    }
  }

  const cloned = cloneNativeProjection({measures,glyphs:measures.flatMap(m=>m.columns.flatMap(c=>c.glyphs)),diagnostics:[],hasBass:false}).measures
  const glyphs = cloned.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
  const ids = [...new Set(glyphs.map(glyph => glyph.lane))].sort((a,b) => a === 'melody' ? -1 : b === 'melody' ? 1 : a === 'bass' ? 1 : b === 'bass' ? -1 : a.localeCompare(b))
  const members = glyphs.filter(glyph => glyph.lane === ids[0])
  const rows = [...new Set(members.flatMap(glyph => [...glyph.lyrics].filter(([,data]) => data.annotation || data.texts.some(text => text.replaceAll('\u200B','').trim())).map(([row]) => row)))].sort((a,b)=>a-b)
  const lane = { id: ids[0] ?? 'melody', y: 0, top: 0, bottom: 0, lyricBottom: members.length ? Math.max(...members.map(glyph => glyph.musicBottom ?? glyph.bottom)) : 0, rows }
  const system = { measures: cloned, lanes: [lane], relations: [] } as unknown as NativeSystem
  placeNativeLyrics(system, lane, measurer)
  const lyricBottom = Math.max(0, ...members.flatMap(glyph => [...(glyph.lyricBaselines ?? [])].flatMap(([row,baseline]) =>
    nativeLyricPieces(glyph.lyrics.get(row)!,glyph.x,baseline,measurer).map(piece=>piece.bottom))))
  const top = members.length ? Math.max(...members.map(glyph => Math.min(0, glyph.coreInk ? nativeCoreInkBox(glyph.coreInk).top : 0))) : 0
  const coreBottom = members.length ? Math.min(...members.map(glyph => Math.max(0, glyph.coreInk ? nativeCoreInkBox(glyph.coreInk).bottom : 0))) : 0
  let core = { top, bottom: coreBottom }
  if (horizontal) {
    // Both endpoint probes consume the same immutable constraint chain.
    cacheNativeHorizontal(horizontal, templates)
    // Credit-based stretch can change slope inside the width interval.
    // Its endpoints alone are insufficient; retain the width-independent
    // shallowest-body proof unless every spring has zero activation force.
    if (fixedWidth) {
      placeNativeCoreHorizontal(cloned, horizontal, horizontal.width)
      core = nativeSystemCore(system, measurer) ?? core
    } else if (nativeCoreHorizontalIsAffine(cloned, horizontal)) {
      // With no dynamic profiles, each cell weight is affine in line width.
      // Its weighted core is a ratio of affine functions and is monotone.
      // Endpoints therefore bound every justified or shortened ending width.
      const minimum = nativeHorizontalSpacing(cloned, horizontal).minimumWidth
      placeNativeCoreHorizontal(cloned, horizontal, minimum)
      const compact = nativeSystemCore(system, measurer)
      placeNativeCoreHorizontal(cloned, horizontal, Math.max(minimum, horizontal.width))
      const full = nativeSystemCore(system, measurer)
      if (compact && full) core = { top: Math.max(compact.top, full.top), bottom: Math.min(compact.bottom, full.bottom) }
    }
  }
  // Sounding ink has width-independent vertical extents. Keep these page
  // edges even when a shortened ending's dynamic profiles are unresolved.
  const music=members.flatMap(glyph=>glyph.musicInk ?? [])
  const edge={top:Math.min(core.top,...music.map(piece=>piece.top)),bottom:Math.max(core.bottom,lyricBottom,...music.map(piece=>piece.bottom))}
  const block = { height: edge.bottom - edge.top, core, ink: [{ left: 0, right: 1, ...edge }], coreGapBefore: measures[0]?.coreGapBefore,
    coreGapScale: 1 }
  if (members.some(glyph => glyph.lyrics.size)) lyricProofBaselines.set(block, new Map(members.map(glyph => [glyph.id,
    [...(glyph.lyricBaselines ?? [])].map(([row, baseline]) => ({data: glyph.lyrics.get(row)!, baseline}))])))
  return block
}
