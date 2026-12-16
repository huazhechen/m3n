import { scoreLayoutConfig } from './score-layout-config.js'
import { SCORE_TEXT_FONT, SCORE_TEXT_WEIGHT } from './font-family.js'
import { nativeStyle } from './native-style.js'
import { NativeSymbols, attrs } from './native-symbols.js'
import type { NativeSystem } from './native-layout-model.js'
import type { NativeAnnotation, NativeGlyph } from './native-model.js'
import type { TextMeasurer } from './native-measure.js'
import type { NativeArc } from './native-arc.js'
import type { NativeInk } from './native-ink.js'
import { nativeRibbonRange } from './native-curve.js'

const annotationSize = (kind: NativeAnnotation['kind']) => kind === 'expression' ? nativeStyle.expression : nativeStyle.annotation

export type NativeRegion = { lane: string; left: number; right: number; top: number; arc?: NativeArc; headingClearance?: number }
export function nativeRegionTop(region: NativeRegion, left: number, right: number) {
  return region.arc ? -(nativeRibbonRange(region.arc, left, right)?.top ?? -region.top) : region.top
}

/** Final annotation primitives, shared by painting and inter-lane clearance. */
export function nativeAnnotationSvg(annotation: NativeAnnotation, y: number, painter: NativeSymbols, meta: Record<string, string | number | undefined> = {}): string {
  const { text, x, textX, baseline, width, height, top, kind } = annotation, framed = kind === 'section'
  const label = painter.text(text, textX, y + baseline, annotationSize(kind), SCORE_TEXT_FONT, { 'font-weight': framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT, ...meta, 'data-m3n-role': 'annotation' })
  return framed ? `<g data-m3n-role="annotation-frame"><rect${attrs({ x: x - width / 2 + nativeStyle.frameStroke / 2, y: y - top + nativeStyle.frameStroke / 2, width: width - nativeStyle.frameStroke, height: height - nativeStyle.frameStroke, stroke: '#000', 'stroke-width': nativeStyle.frameStroke, fill: 'none' })}/>${label}</g>` : label
}

/** Direct geometry for the same text/frame used by nativeAnnotationSvg. */
export function nativeAnnotationPieces(annotation: NativeAnnotation, measurer: TextMeasurer): NativeInk[] {
  const framed = annotation.kind === 'section'
  const metrics = measurer.measureText(annotation.text, { fontSize: annotationSize(annotation.kind), fontFamily: SCORE_TEXT_FONT,
    fontWeight: framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT, fontStyle: 'normal' })
  const text = { left: annotation.textX + (metrics.inkLeft ?? 0), right: annotation.textX + (metrics.inkRight ?? metrics.w),
    top: annotation.baseline - metrics.baseline, bottom: annotation.baseline - metrics.baseline + (metrics.inkBottom ?? metrics.h) }
  return framed ? [text, { left: annotation.x - annotation.width / 2, right: annotation.x + annotation.width / 2,
    top: -annotation.top, bottom: -annotation.top + annotation.height }] : [text]
}

function annotationFrame(glyph: NativeGlyph, kind: NativeAnnotation['kind'], measurer: TextMeasurer, width: number, margin: number, local: boolean, anchor = glyph.x) {
  const rawText = kind === 'chord' ? glyph.event?.chord : kind === 'text' ? glyph.event?.text : kind === 'expression' ? glyph.event?.expression
    : glyph.event?.sectionLabelBreakAfter ? glyph.event.sectionLabel : undefined
  if (!rawText || !glyph.annotations.includes(rawText)) return undefined
  const text = kind === 'expression' && glyph.tempoAnnotation ? `${rawText} (${glyph.tempoAnnotation})` : rawText
  const framed = kind === 'section', padding = framed ? nativeStyle.annotation * 0.25 : 0
  const metrics = measurer.measureText(text, { fontSize: annotationSize(kind), fontFamily: SCORE_TEXT_FONT, fontWeight: framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT })
  const inkLeft = framed ? Math.min(0, metrics.inkLeft ?? 0) : metrics.inkLeft ?? 0
  const inkRight = framed ? Math.max(metrics.w, metrics.inkRight ?? metrics.w) : metrics.inkRight ?? metrics.w
  const w = inkRight - inkLeft + 2 * padding, h = metrics.h + 2 * padding
  const first = measurer.measureText([...text][0]!, { fontSize: annotationSize(kind), fontFamily: SCORE_TEXT_FONT, fontWeight: framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT })
  // Keep the first-character anchor, but only painted text or a visible
  // frame can touch a margin or require clearance over nearby music.
  const left = framed ? margin : Math.max(margin, Math.min(anchor - first.w / 2 + inkLeft, width - margin - w))
  const right = left + w
  // A standalone heading clears the whole lane's core, then only those
  // decorations its frame actually covers; the first note is not its footprint.
  const gap = nativeStyle.music / (local ? scoreLayoutConfig.page.annotationGapDivisor : scoreLayoutConfig.page.chordGapDivisor)
  return { text, kind, framed, padding, metrics, inkLeft, left, right, w, h, gap }
}
function annotationAt(frame: NonNullable<ReturnType<typeof annotationFrame>>, bottom: number): NativeAnnotation {
  const {text, kind, left, w, h, padding, inkLeft, metrics} = frame, top = bottom + h
  return { text, kind, x: left + w / 2, textX: left + padding - inkLeft, top, width: w, height: h, baseline: -top + padding + metrics.baseline }
}

/** One-sided proof only. Actual regions contain this fixed music and may lift
 * the label further; horizontal text/frame anchors use the same placement. */
export function nativeAnnotationTopWitnesses(glyphs: readonly { glyph: NativeGlyph; x: number }[], musicTop: (left: number, right: number) => number, measurer: TextMeasurer, width: number, margin: number): NativeInk[] {
  const pieces: NativeInk[] = []
  for (const {glyph, x} of glyphs) {
    if (!glyph.annotations.length) continue
    for (const kind of ['chord', 'expression', 'text', 'section'] as const) {
      const frame = annotationFrame(glyph, kind, measurer, width, margin, kind !== 'chord', x)
      if (!frame) continue
      const bottom = Math.max(frame.gap, musicTop(frame.left, frame.right) + frame.gap)
      pieces.push(...nativeAnnotationPieces(annotationAt(frame, bottom), measurer))
    }
  }
  return pieces
}

/** Local descriptions clear covered ink; standalone headings share the lane's
 * core reference. Coordinates are lane-relative, independent of pagination;
 * annotation height cannot feed back into an arc.
 */
export function placeNativeAnnotations(system: NativeSystem, regions: NativeRegion[], measurer: TextMeasurer,
  width: number, margin: number, local: boolean, coreTops?: ReadonlyMap<string, number>) {
  const glyphs = system.measures.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
  for (const kind of local ? ['text', 'expression', 'section'] as const : ['chord'] as const) {
    // Place text before expressions so expressions stack above same-position
    // instructions, matching staff notation. Reverse expression order so a
    // local continuation does not rise above the opening expression.
    for (const glyph of kind === 'expression' ? [...glyphs].reverse() : glyphs) {
      const frame = annotationFrame(glyph, kind, measurer, width, margin, local)
      if (!frame) continue
      const {framed, gap, left, right} = frame
      const bottom = Math.max((framed ? coreTops?.get(glyph.lane) ?? 0 : 0) + gap,
        ...regions.filter(region => region.lane === glyph.lane && region.right >= left && region.left <= right)
          .map(region => nativeRegionTop(region, left, right) + (framed ? region.headingClearance ?? gap : gap)))
      const item = annotationAt(frame, bottom), top = item.top
      glyph.annotationLayout ??= []
      glyph.annotationLayout.push(item)
      regions.push({ lane: glyph.lane, left, right, top })
      const lane = system.lanes.find(lane => lane.id === glyph.lane)!
      lane.top = Math.max(lane.top, top)
    }
  }
}
