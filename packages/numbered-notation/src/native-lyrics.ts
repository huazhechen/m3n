import { scoreLayoutConfig } from './score-layout-config.js'
import { SCORE_TEXT_FONT, SCORE_TEXT_WEIGHT } from './font-family.js'
import { lyricSpacing, hasLyricHyphen, connectsLyricWord, lyricHyphenGeometry } from './lyric-spacing.js'
import { nativeStyle } from './native-style.js'
import type { NativeLane, NativeSystem } from './native-layout-model.js'
import type { NativeGlyph } from './native-model.js'
import type { TextMeasurer, TextMetrics } from './native-measure.js'
import { NativeSymbols, attrs, line } from './native-symbols.js'
import { nativeSvgNumber as n } from './native-svg-number.js'
import { nativeSvgInk, unionNativeInk, type NativeInk } from './native-ink.js'
import type { LyricRowData } from './lyrics.js'

type LyricPieceCache={data:LyricRowData;x:number;baseline:number;next?:number;measurer:TextMeasurer;pieces:NativeInk[]}
const placedPieces=new WeakMap<NativeGlyph,Map<number,LyricPieceCache>>()
export type NativeLyricHeightCache=WeakMap<LyricRowData,{top:number;bottom:number}>
const heightContexts=new WeakMap<TextMeasurer,NativeLyricHeightCache>()
type LyricPlacement = {text:string;visible:boolean;half:number;center:number;prefixWidth:number}
type LyricPreparation={placement?:LyricPlacement;metrics?:TextMetrics;annotation?:TextMetrics;underline?:TextMetrics}
const lyricPreparations=new WeakMap<NativeLyricHeightCache,WeakMap<LyricRowData,LyricPreparation>>()
function lyricPreparation(data:LyricRowData,measurer:TextMeasurer):LyricPreparation|undefined {
  const context=heightContexts.get(measurer)
  if(!context)return undefined
  let cache=lyricPreparations.get(context)
  if(!cache){cache=new WeakMap();lyricPreparations.set(context,cache)}
  let prepared=cache.get(data)
  if(!prepared){prepared={};cache.set(data,prepared)}
  return prepared
}
export function cacheNativeLyricHeights(measurer:TextMeasurer,cache:NativeLyricHeightCache){heightContexts.set(measurer,cache)}
export function releaseNativeLyricHeights(measurer:TextMeasurer|undefined){if(measurer)heightContexts.delete(measurer)}
function lyricHeight(data:LyricRowData,measurer:TextMeasurer) {
  const cache=heightContexts.get(measurer),saved=cache?.get(data)
  if(saved)return saved
  const pieces=nativeLyricPieces(data,0,0,measurer)
  const height={top:Math.min(...pieces.map(piece=>piece.top)),bottom:Math.max(...pieces.map(piece=>piece.bottom))}
  cache?.set(data,height)
  return height
}
/** Final row placement is read by core measurement and lane collision geometry.
 * Reuse exact rounded primitives, invalidating on every placement input. */
export function placedNativeLyricPieces(glyph:NativeGlyph,row:number,baseline:number,measurer:TextMeasurer):NativeInk[] {
  let rows=placedPieces.get(glyph)
  const data=glyph.lyrics.get(row)!,next=glyph.lyricHyphenEnds?.get(row),saved=rows?.get(row)
  if(saved && saved.data===data && saved.x===glyph.x && saved.baseline===baseline && saved.next===next && saved.measurer===measurer)return saved.pieces
  const pieces=nativeLyricPieces(data,glyph.x,baseline,measurer,next)
  if(!rows){rows=new Map();placedPieces.set(glyph,rows)}
  rows.set(row,{data,x:glyph.x,baseline,next,measurer,pieces})
  return pieces
}

// Align the spoken text to its note. Opening and closing punctuation is
// painted and measured, but does not move the word's alignment centre.
const lyricPunctuation = new Set("（([［｛〈《「『【〔〖〘〚‘“，。！？；：、,.!?;:）)]］｝〉》」』】〕〗〙〛’”\"'…—–")
function lyricParts(text: string) {
  let start = 0, end = text.length
  while (start < end && lyricPunctuation.has(text[start]!)) start++
  while (end > start && lyricPunctuation.has(text[end - 1]!)) end--
  return { prefix: text.slice(0, start), body: text.slice(start, end) }
}

function lyricPlacementData(data: LyricRowData, measurer: TextMeasurer): LyricPlacement {
  const prepared=lyricPreparation(data,measurer)
  if(prepared?.placement)return prepared.placement
  const text = data.texts.join(''), size = nativeStyle.lyric
  const visible = Boolean(text.replaceAll('\u200B', '').trim())
  const { prefix, body } = lyricParts(text)
  const bodyMetrics = measurer.measureText(body, { fontSize: size, fontFamily: SCORE_TEXT_FONT, textAlign: 'center' })
  const prefixMetrics = prefix ? measurer.measureText(prefix, { fontSize: size, fontFamily: SCORE_TEXT_FONT }) : undefined
  // Keep the original arithmetic order when adding the variable note anchor.
  const half=(bodyMetrics.advance ?? bodyMetrics.w)/2,center=bodyMetrics.centerOffset ?? 0,prefixWidth=prefixMetrics ? prefixMetrics.advance ?? prefixMetrics.w : 0
  const placement = {text,visible,half,center,prefixWidth}
  if(prepared)prepared.placement=placement
  return placement
}

function lyricPlacement(data: LyricRowData, x: number, measurer: TextMeasurer) {
  const { text, visible, half, center, prefixWidth } = lyricPlacementData(data, measurer)
  return { text, visible, left: x - half - center - prefixWidth }
}

function lyricTextInk(metrics: TextMetrics, at: number, baseline: number, end = false): NativeInk {
  const origin = n(at) - (end ? metrics.advance ?? metrics.w : 0)
  return { left: origin + (metrics.inkLeft ?? 0), right: origin + (metrics.inkRight ?? metrics.w),
    top: n(baseline) - metrics.baseline, bottom: n(baseline) - metrics.baseline + (metrics.inkBottom ?? metrics.h) }
}

/** Prepare the first painted text primitive for repeated horizontal queries.
 * Keep the painter's anchor arithmetic and coordinate rounding in each query. */
export function prepareNativeLyricText(data: LyricRowData, baseline: number, measurer: TextMeasurer) {
  if (!data.texts.some(text => text.replaceAll('\u200B', '').trim()) && !data.annotation) return undefined
  const { text, visible, half, center, prefixWidth } = lyricPlacementData(data, measurer)
  const prepared = lyricPreparation(data, measurer)
  const key = visible ? 'metrics' : 'annotation'
  const metrics = prepared?.[key] ?? measurer.measureText(visible ? text : data.annotation!, {
    fontSize: n(nativeStyle.lyric), fontFamily: SCORE_TEXT_FONT, fontWeight: SCORE_TEXT_WEIGHT, fontStyle: 'normal',
  })
  if (prepared) prepared[key] = metrics
  return (x: number) => {
    const left = x - half - center - prefixWidth
    return lyricTextInk(metrics, visible ? left : left - lyricSpacing.fontSize / 8, baseline, !visible)
  }
}

function lyricFragment(data: LyricRowData, x: number, baseline: number, measurer: TextMeasurer, meta: Record<string, string | number | undefined> = {}, nextLeft?: number) {
  const { text, visible, left } = lyricPlacement(data, x, measurer)
  if (!visible && !data.annotation) return ''
  const painter = new NativeSymbols(measurer), size = nativeStyle.lyric
  let svg = visible ? painter.text(text, left, baseline, size, SCORE_TEXT_FONT, { ...meta, 'data-m3n-role': 'lyric', 'data-m3n-underlined': data.underlined ? 'true' : undefined }) : ''
  if (data.underlined && visible) {
    const metrics = measurer.measureText(text, { fontSize: size, fontFamily: SCORE_TEXT_FONT })
    const stroke = size * (0.8 / 18.04), y = baseline + metrics.h - metrics.baseline + size * 0.1 + stroke / 2
    const ink = nativeSvgInk(svg, measurer)
    svg += line(ink.left, y, ink.right, y, stroke)
  }
  if (visible && hasLyricHyphen(data.word)) {
    const ink = nativeLyricPieces({ ...data, word: undefined, annotation: undefined }, x, baseline, measurer)[0]!
    const h = lyricHyphenGeometry(ink.right, baseline, size, nextLeft)
    svg += `<g data-m3n-role="lyric" class="lyric-hyphen">${line(h.left, h.y, h.right, h.y, h.stroke)}</g>`
  }
  if (data.annotation) svg += painter.text(data.annotation, left - lyricSpacing.fontSize / 8, baseline, size, SCORE_TEXT_FONT, { ...meta, 'text-anchor': 'end', 'data-m3n-role': 'lyric-prefix' })
  return svg
}

const unionLyricPieces = (pieces: NativeInk[]) => pieces.length ? unionNativeInk(pieces) : { left: 0, right: 0, top: 0, bottom: 0 }
/** Painted lyric primitives directly from the painter's text/line geometry.
 * Round coordinates exactly as SVG serialization does; interaction attributes
 * have no ink and need not be emitted and parsed during layout. */
export function nativeLyricPieces(data: LyricRowData, x: number, baseline: number, measurer: TextMeasurer, nextLeft?: number): NativeInk[] {
  if (!data.texts.some(text => text.replaceAll('\u200B', '').trim()) && !data.annotation) return []
  const { text, visible, left } = lyricPlacement(data, x, measurer), size = nativeStyle.lyric
  const prepared=lyricPreparation(data,measurer)
  const textInk = (value: string, at: number, end = false): NativeInk => {
    const key=end ? 'annotation' : 'metrics'
    const metrics = prepared?.[key] ?? measurer.measureText(value, { fontSize: n(size), fontFamily: SCORE_TEXT_FONT, fontWeight: SCORE_TEXT_WEIGHT, fontStyle: 'normal' })
    if(prepared)prepared[key]=metrics
    return lyricTextInk(metrics, at, baseline, end)
  }
  const pieces: NativeInk[] = []
  if (visible) {
    const ink = textInk(text, left)
    pieces.push(ink)
    if (hasLyricHyphen(data.word)) {
      const h = lyricHyphenGeometry(ink.right, baseline, size, nextLeft), half = n(h.stroke) / 2
      pieces.push({ left: n(h.left) - half, right: n(h.right) + half, top: n(h.y) - half, bottom: n(h.y) + half })
    }
    if (data.underlined) {
      const metrics = prepared?.underline ?? measurer.measureText(text, { fontSize: size, fontFamily: SCORE_TEXT_FONT })
      if(prepared)prepared.underline=metrics
      const stroke = size * (0.8 / 18.04), half = n(stroke) / 2
      const y = n(baseline + metrics.h - metrics.baseline + size * 0.1 + stroke / 2)
      pieces.push({ left: n(ink.left) - half, right: n(ink.right) + half, top: y - half, bottom: y + half })
    }
  }
  if (data.annotation) pieces.push(textInk(data.annotation, left - lyricSpacing.fontSize / 8, true))
  return pieces
}

/** The same fragment supplies horizontal reservation and the final painting. */
export function nativeLyricInk(data: LyricRowData, measurer: TextMeasurer) {
  // Empty alignment slots remain semantic objects without visible ink.
  if (!data.texts.some(text => text.replaceAll('\u200B', '').trim()) && !data.annotation) return { left: 0, right: 0, top: 0, bottom: 0 }
  const ink = unionLyricPieces(nativeLyricPieces(data, 0, 0, measurer))
  const text = data.texts.join(''), size = nativeStyle.lyric
  const advance = (value: string) => { const m = measurer.measureText(value, { fontSize: size, fontFamily: SCORE_TEXT_FONT }); return m.advance ?? m.w }
  const { body } = lyricParts(text)
  // Reserve ordinary word advances; punctuation and visit numbers contribute
  // only their painted ink, without a full character's invisible side bearings.
  if (!body) return ink
  const left = -advance(body) / 2
  return { ...ink, left: Math.min(ink.left, left), right: Math.max(ink.right, left + advance(body)) }
}

export function nativeLyricSvg(glyph: NativeGlyph, row: number, baseline: number, system: number, measurer: TextMeasurer): string {
  const data = glyph.lyrics.get(row)!
  const meta = { 'data-m3n-id': glyph.xmlId, 'data-m3n-tuplet-slot': glyph.event?.kind === 'tuplet' ? glyph.slot : undefined, 'data-m3n-rendition': row + 1, 'data-m3n-passes': [...(data.passes ?? [row + 1])].join('-'), 'data-m3n-system': system, 'data-m3n-measure': glyph.measureId }
  return `<g${attrs({ ...meta, 'data-m3n-role': 'lyric-fragment' })}>${lyricFragment(data, glyph.x, baseline, measurer, meta, glyph.lyricHyphenEnds?.get(row))}</g>`
}

/** Pack the rows present at each musical slot into measured visual tiers.
 * Verse numbers remain semantic: missing verse 1 must not push verse 2 down,
 * while an explicit zero-width token still holds its place at that slot.
 * Painting and lane spacing consume these same per-glyph baselines.
 */
export function placeNativeLyrics(system: NativeSystem, lane: NativeLane, measurer: TextMeasurer) {
  const glyphs = system.measures.flatMap(m => m.columns.flatMap(c => c.glyphs)).filter(g => g.lane === lane.id)
  if(!glyphs.some(glyph=>glyph.lyrics.size)) {
    lane.bottom=Math.max(lane.bodyBottom ?? 0,lane.lyricBottom ?? lane.bodyBottom ?? 0)
    return
  }
  const tiers: {glyph:NativeGlyph;row:number}[][] = []
  const active = new Map<NativeGlyph,number[]>()
  for (const glyph of glyphs) {
    // An allocated empty slot is explicit alignment, just like a zero-width
    // token. Only an absent row entry is eligible for local collapse.
    const rows = lane.rows.filter(row => glyph.lyrics.has(row))
    active.set(glyph,rows)
    rows.forEach((row,index) => { (tiers[index] ??= []).push({glyph,row}) })
  }
  let bottom = lane.lyricBottom ?? lane.bodyBottom ?? 0
  const baselines: number[] = []
  for (const tier of tiers) {
    const boxes = tier.filter(({glyph,row}) => {
      const data = glyph.lyrics.get(row)!
      return data.annotation || data.texts.some(text => text.replaceAll('\u200B','').trim())
    }).map(({glyph,row}) => lyricHeight(glyph.lyrics.get(row)!,measurer))
    // A placeholder-only tier still reserves an actual font row when a lower
    // verse is present. Its invisible glyph has no ink to measure itself.
    const fallback = boxes.length ? undefined : measurer.measureText('M',{fontSize:nativeStyle.lyric,fontFamily:SCORE_TEXT_FONT})
    const top = fallback ? -fallback.baseline : Math.min(...boxes.map(b => b.top))
    const lower = fallback ? fallback.h-fallback.baseline : Math.max(...boxes.map(b => b.bottom))
    const gapDivisor = baselines.length ? scoreLayoutConfig.page.lyricGapDivisor : scoreLayoutConfig.page.musicLyricGapDivisor
    const y = bottom + nativeStyle.music / gapDivisor - top
    baselines.push(y); bottom = y+lower
  }
  // Empty slots retain their rendition metadata even when the whole system
  // has no visible text in that verse. Reuse a tier without adding blank height.
  for (const glyph of glyphs) glyph.lyricBaselines = new Map([...glyph.lyrics.keys()].sort((a, b) => a - b).map(row => [
    row, baselines[Math.max(0,active.get(glyph)!.indexOf(row))] ?? bottom,
  ]))
  // Per-glyph placement belongs to this layout, never to shared lyric data.
  for (const [index, glyph] of glyphs.entries()) {
    glyph.lyricHyphenEnds = undefined
    for (const [row, data] of glyph.lyrics) {
      if (!hasLyricHyphen(data.word)) continue
      const next = glyphs.slice(index + 1).find(other =>
        other.lyrics.get(row)?.texts.some(value => value.replaceAll('\u200B', '').trim()))
      const nextData = next?.lyrics.get(row)
      if (!next || !nextData || !connectsLyricWord(data.word, nextData.word)
        || glyph.lyricBaselines?.get(row) !== next.lyricBaselines?.get(row)) continue
      const ink = nativeLyricPieces({ ...nextData, word: undefined, annotation: undefined }, next.x, 0, measurer)[0]!
      ;(glyph.lyricHyphenEnds ??= new Map()).set(row, ink.left)
    }
  }
  lane.bottom = Math.max(lane.bodyBottom ?? 0, bottom)
}
