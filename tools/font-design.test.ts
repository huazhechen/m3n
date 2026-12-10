import { systemScoreFont } from './lib/system-score-font.mjs'
import { WidthSearchPruned } from '../packages/numbered-notation/src/layout/width-search-error.js'
import { parseM3NDocument } from '@m3n/notation'
import fontkit from '@pdf-lib/fontkit'
import { readFileSync } from 'node:fs'
import { beforeAll, expect, it, vi } from 'vitest'
import { fontDesignGlyphPath, fontDesignPathInk } from '../packages/numbered-notation/src/font-design-path.js'
import { designTextStyle, fontDesignMeasurer, prepareFontDesigns } from '../packages/numbered-notation/src/font-design.js'
import { SCORE_CJK_FONT, SCORE_LATIN_FONT, SCORE_MUSIC_FONT, SCORE_TEXT_FONT } from '../packages/numbered-notation/src/font-family.js'
import { scorePageCost } from '../packages/numbered-notation/src/layout/quality.js'
import * as pageBounds from '../packages/numbered-notation/src/layout/height-feasibility.js'
import { withScoreWidthCandidatePolicy } from '../packages/numbered-notation/src/layout/width-candidate-policy.js'
import { measureNativeControl } from '../packages/numbered-notation/src/native-controls.js'
import { nativeSvgInk } from '../packages/numbered-notation/src/native-ink.js'
import { layoutNativeScore, NativeLayoutTask } from '../packages/numbered-notation/src/native-layout.js'
import { NumberedTextMeasurementCache } from '../packages/numbered-notation/src/native-measure.js'
import { nativeLayoutQuality } from '../packages/numbered-notation/src/native-quality.js'
import { NativeNumberedNotationScore, PreparedNumberedNotationScore } from '../packages/numbered-notation/src/native-score.js'
import { NativeSymbols } from '../packages/numbered-notation/src/native-symbols.js'
import { scoreLayoutConfig } from '../packages/numbered-notation/src/score-layout-config.js'

const root = new URL('../packages/numbered-notation/src/font-assets/', import.meta.url)
const resources = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8')).fonts.map((font: { file: string; characters: string }) => ({
  ...font, url: '', data: new Uint8Array(readFileSync(new URL(font.file, root))),
}))
beforeAll(() => prepareFontDesigns([...resources, systemScoreFont()]))

it('measures and renders Segno with real design fonts', () => {
  const measurer = fontDesignMeasurer()!
  expect(measureNativeControl('segno', '𝄋', measurer).width).toBeGreaterThan(0)
  const source = '{title="Font design"}{key=C}{4/4}\nN: {segno}1 2 3 4 |{br} 5 6 7 1e |||'
  const pages = NativeNumberedNotationScore.create(parseM3NDocument(source)).render({ width: 720, paged: true, textMeasurer: measurer })
  expect(pages.length).toBeGreaterThan(0)
  expect(pages.every(page => page.includes('text-rendering="geometricPrecision"'))).toBe(true)
})

it('preserves TrueType contours starting off-curve without inserting an extra segment', () => {
  const font = fontkit.create(resources.find((font: { file: string }) => font.file === 'Bravura.ttf').data)
  const path = fontDesignGlyphPath(font.glyphForCodePoint(0xe080))
  const commands = (path as typeof path & { commands: { command: string; args: number[] }[] }).commands
  expect(commands[1]).toEqual({ command: 'quadraticCurveTo', args: [450, 104, 450, 0] })
  expect(commands[10]).toEqual({ command: 'moveTo', args: [160, 7] })
  const ink = fontDesignPathInk(path, designTextStyle.italicShear)!
  expect(ink.left).toBeCloseTo(12.977794510942516, 10)
  expect(ink.right).toBeCloseTo(457.0329463637198, 10)
})

it('uses exact TTF outlines and advances without canvas, DOM or pixel ratios', () => {
  const font = fontkit.create(resources.find((font: { file: string }) => font.file.startsWith('Barlow')).data)
  const measurer = fontDesignMeasurer(new NumberedTextMeasurementCache())!
  const glyph = font.glyphForCodePoint(48), box = glyph.path.bbox, scale = 24 / font.unitsPerEm
  const style = { fontSize: 24, fontFamily: SCORE_LATIN_FONT }
  const expected = { advance: glyph.advanceWidth * scale, baseline: box.maxY * scale,
    h: (box.maxY - box.minY) * scale, inkLeft: box.minX * scale, inkRight: box.maxX * scale }
  expect(measurer.measureText('0', style)).toMatchObject(expected)
  vi.stubGlobal('devicePixelRatio', 3)
  vi.stubGlobal('document', { createElement() { throw new Error('Canvas must not be consulted') } })
  try { expect(measurer.measureText('0', style)).toMatchObject(expected) }
  finally { vi.unstubAllGlobals() }
})

it('shapes kerning and ligatures before accumulating advances and glyph bounds', () => {
  const font = fontkit.create(resources.find((font: { file: string }) => font.file.startsWith('Barlow')).data)
  const measurer = fontDesignMeasurer()!
  for (const text of ['AV', 'office', 'éà', '1 2 3']) {
    const run = font.layout(text), value = measurer.measureText(text, { fontSize: 24, fontFamily: SCORE_LATIN_FONT })
    expect(value.advance).toBeCloseTo(run.advanceWidth * 24 / font.unitsPerEm, 10)
  }
})

it('resolves mixed text through the installed design fonts and rejects missing characters', () => {
  const measurer = fontDesignMeasurer()!, style = { fontSize: 16, fontFamily: SCORE_TEXT_FONT }
  const parts = ['口琴', 'ABC', '\uE522']
  const sum = parts.reduce((sum, text) => sum + measurer.measureText(text, style).advance!, 0)
  expect(measurer.measureText(parts.join(''), style).advance).toBeCloseTo(sum, 10)
  expect(measurer.measureText('\uE522', { ...style, fontFamily: SCORE_MUSIC_FONT }).h).toBeGreaterThan(0)
  expect(() => measurer.measureText('\u{10FFFF}', style)).toThrow('设计字体缺少字符')
})

it('paints bold and italic explicitly instead of requesting platform synthesis', () => {
  const measurer = fontDesignMeasurer()!, painter = new NativeSymbols(measurer)
  const bold = painter.text('口琴', 0, 0, 16, SCORE_CJK_FONT, { 'font-weight': 700 })
  expect(bold).toContain('font-synthesis="none"')
  expect(bold).toContain(`stroke-width="${16 * designTextStyle.boldStrokeEm}"`)
  const ink = nativeSvgInk(bold, measurer), metrics = measurer.measureText('口琴', { fontFamily: SCORE_CJK_FONT, fontSize: 16, fontWeight: 700 })
  expect(ink.left).toBeCloseTo(metrics.inkLeft!, 8)
  expect(ink.right).toBeCloseTo(metrics.inkRight!, 8)
  const italic = painter.text('p', 20, 30, 16, SCORE_LATIN_FONT, { 'font-style': 'italic' })
  expect(italic).toContain('font-style="normal"')
  expect(italic).toContain('transform="matrix(1 0 -')
  const font = fontkit.create(resources.find((font: { file: string }) => font.file.startsWith('Barlow')).data)
  const italicMetrics = measurer.measureText('p', { fontSize: 16, fontFamily: SCORE_LATIN_FONT, fontStyle: 'italic' })
  const sheared = fontDesignPathInk(font.glyphForCodePoint(112).path, designTextStyle.italicShear)!
  // Independent FontTools TransformPen + BoundsPen reference.
  expect(sheared.left).toBeCloseTo(28.154658755038227, 10)
  expect(sheared.right).toBeCloseTo(514.7094240616719, 10)
  expect(italicMetrics.inkLeft).toBeCloseTo(sheared.left * 16 / font.unitsPerEm, 10)
  expect(italicMetrics.inkRight).toBeCloseTo(sheared.right * 16 / font.unitsPerEm, 10)
  // FontTools BoundsPen reference: fontkit's quadratic-to-cubic bbox loses
  // precision here (-17.453125 instead of -17.454545454545453).
  expect(fontDesignPathInk(font.glyphForCodePoint(0x128).path)!.left).toBeCloseTo(-17.454545454545453, 10)
})

it('reserves a fixed raster edge guard without changing design glyph metrics', () => {
  const score = parseM3NDocument('{title="口琴"}{4/4}\nN: 1 2 3 4 |||')
  const layout = layoutNativeScore(score, { width: 528, paged: true, pageMargin: 0 })
  expect(layout.margin).toBe(2)
  expect(layout.measurer.designMetrics).toBe(true)
  expect(layoutNativeScore(score, { width: 528, paged: true, pageMargin: 32 }).margin).toBe(32)
})

// This score used to leave local hairpin rows unresolved, causing thousands
// of disjoint-prefix searches at the 600px candidate.
it('engraves local hairpins without partition enumeration', () => {
  const source = "{4/4}\nN: " + '{lg}1~ 1~ 1^{tr}{/} | {cresc}1 2 3 4{/} | '.repeat(48)
  const document = parseM3NDocument(source)
  // Preserve the spacing fixture that exercises local ending-bound search.
  const groupRatio = scoreLayoutConfig.numbered.groupSpacingRatio
  try {
    scoreLayoutConfig.numbered.groupSpacingRatio = .5
    const timings: Record<string, number> = {}
    const layout = layoutNativeScore(document, { width: 600, pageMargin: 0, paged: true, textMeasurer: fontDesignMeasurer()! }, timings)
    expect(layout.pages.length).toBeGreaterThan(0)
    expect(timings.numericEndingBoundsMs).toBeUndefined()
    expect(timings.pageBoundDpSolves ?? 0).toBeLessThan(100)
  } finally {
    scoreLayoutConfig.numbered.groupSpacingRatio = groupRatio
  }
}, 30000)

it('uses the painted number and white frame as numeric row-edge geometry, including page-edge clamps', async () => {
  const { placeNativeBarLabels } = await import('../packages/numbered-notation/src/native-system-labels.js')
  const { nativeSvgPieces } = await import('../packages/numbered-notation/src/native-ink.js')
  const measurer = fontDesignMeasurer()!
  const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||'), {width:528,paged:true,textMeasurer:measurer})
  const system = layout.systems[0]!, measure = system.measures[0]!
  for (const number of [1, 12, 123, 9999]) for (const width of [128, 528, 720])
    for (const x of [-2.1234567, 3.1234567, width - .1234567, width + 5.1234567]) {
      measure.number = number; measure.barX = x
      system.decorationLayout = []
      placeNativeBarLabels(system, [], measurer, false, width)
      const label = system.decorationLayout.find(label => label.measureNumber)!
      expect(label.ink).toEqual(nativeSvgPieces(label.svg, measurer))
    }
})

it('completes credited rows when the conservative page proof is inconclusive',()=>{
  const score=parseM3NDocument("{4/4}\nN: " + '{lg}1~ 1~ 1^{tr}{/} | {cresc}1 2 3 4{/} | '.repeat(16))
  const options={width:696,paged:true,pageMargin:0,textMeasurer:fontDesignMeasurer()}
  const expected=layoutNativeScore(score,options)
  const timings:Record<string,number>={}
  // Keep the exact candidate eligible even if the new hard bar gap changes
  // its page count; a font-cost bound must not turn this into a losing trial.
  const actual=layoutNativeScore(score,options,timings,0,expected.pages.length)
  expect(actual.pages.length).toBe(expected.pages.length)
  expect(nativeLayoutQuality(actual)).toEqual(nativeLayoutQuality(expected))
  expect(timings.pageFeasibilityPrunes ?? 0).toBe(0)
  expect(timings.completedLayoutTrials).toBeGreaterThan(0)
})

it('constructs corrected TrueType outlines without decoding and discarding every fontkit path',()=>{
  const font=fontkit.create(resources.find((font:{file:string})=>font.file.startsWith('Barlow')).data)
  const Path=font.glyphForCodePoint(48).path.constructor as new()=>ReturnType<typeof fontDesignGlyphPath>
  let discarded=0
  class Glyph {
    _getContours(){return [[{x:0,y:0,onCurve:true},{x:10,y:0,onCurve:true},{x:0,y:10,onCurve:true}]]}
    get path(){discarded++;return new Path()}
  }
  for(let index=0;index<16;index++) {
    const glyph=new Glyph() as unknown as Parameters<typeof fontDesignGlyphPath>[0]
    const path=fontDesignGlyphPath(glyph)
    expect(fontDesignGlyphPath(glyph)).toBe(path)
    expect(fontDesignPathInk(path)).toEqual({left:0,right:10,top:0,bottom:10})
  }
  expect(discarded).toBe(1)
})

it('rejects losing fixed plans before engraving while preserving exact width candidates', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '{lg}1~ 1~ 1^{tr}{/} | {cresc}1 2 3 4{/} | '.repeat(40))
  const timings: Record<string, number> = {}
  let pruned = 0
  const shared = { pageMargin: 0, textMeasurer: fontDesignMeasurer(), textMeasurementCache: new NumberedTextMeasurementCache() }
  const exhaustiveTask = new NativeLayoutTask(), boundedTask = new NativeLayoutTask()
  const incumbent = PreparedNumberedNotationScore.measure(document, { ...shared, width: 540, layoutTask: exhaustiveTask })
  const bound = { width: 540, quality: 1 / (1 + incumbent.quality.totalCost + scorePageCost(incumbent.pageCount)) }
  for (const width of [480, 528, 540, 606, 720]) {
    const options = { ...shared, width }
    const exact = width === bound.width ? incumbent : PreparedNumberedNotationScore.measure(document, { ...options, layoutTask: exhaustiveTask })
    const quality = 1 / (1 + exact.quality.totalCost + scorePageCost(exact.pageCount))
    try {
      const measured = withScoreWidthCandidatePolicy({ widthBound: bound }, () => PreparedNumberedNotationScore.measure(document, { ...options, layoutTask: boundedTask }, timings))
      expect(measured.quality).toEqual(exact.quality)
      expect(measured.pageCount).toBe(exact.pageCount)
      expect(measured.systemCount).toBe(exact.systemCount)
    } catch (error) {
      expect(error).toBeInstanceOf(WidthSearchPruned)
      expect(quality).toBeLessThanOrEqual(bound.quality)
      pruned++
    }
  }
  expect(pruned).toBeGreaterThan(0)
  expect(timings.fixedPlanPageBoundPrunes).toBeGreaterThan(0)
})

it('keeps deferred annotation and tuplet proofs conservative with system Chinese design fonts', async () => {
  const { nativeRowCoreLowerBound } = await import('../packages/numbered-notation/src/native-row-geometry.js')
  for (const source of [
    '{4/4}\nN: {text="轻柔"}{lg}([1ee23:2]) 4 5 6{/} | ([765:2]) 4 3 2 |||',
    '{4/4}\n===A{br}\nN: {chord=C}{expression="Andante"}{text="继续"}([123:2]) 4 5 6 | ([765:2]) 4 3 2 |||',
  ]) for (const minimumNoteGap of [8, 12, 16]) {
    // The same immutable row template serves later widths and projections.
    const templates = new Map()
    for (const width of [528, 624, 720]) {
      const layout = layoutNativeScore(parseM3NDocument(source), { width, minimumNoteGap, paged: true, textMeasurer: fontDesignMeasurer()! })
      expect(layout.systems).toHaveLength(1)
      const row = layout.systems[0]!, tupletsByFirst = new Map<string, typeof layout.relations>()
      for (const relation of layout.relations) if (relation.kind === 'tuplet') {
        const peers = tupletsByFirst.get(relation.first.id) ?? []
        peers.push(relation); tupletsByFirst.set(relation.first.id, peers)
      }
      const options = {width: width - 2 * layout.margin, pageWidth: width, x: layout.margin, margin: layout.margin, minimumNoteGap, tupletsByFirst}
      const lower = nativeRowCoreLowerBound(row.measures, layout.measurer, options, templates, true)
      const actual = layout.verticalBlocks[layout.headerBlocks.length]!, axis = actual.baseline!
      // A later placement must not change the old proof's horizontal anchors.
      for (const measure of row.measures) for (const column of measure.columns) for (const glyph of column.glyphs) glyph.x += 73
      options.x += 100; options.width -= 100
      const geometry = lower.lowerBoundGeometry!
      const pieces = actual.ink!.map(piece => ({...piece, top: piece.top - axis, bottom: piece.bottom - axis}))
      expect(geometry.top).toBeGreaterThanOrEqual(Math.min(...pieces.map(piece => piece.top)) - 1e-7)
      expect(lower.core!.top).toBeGreaterThanOrEqual(actual.core!.top - axis - 1e-7)
      for (const witness of geometry.topInk!) expect(pieces.some(piece => piece.left <= witness.left + 1e-7 && piece.right >= witness.right - 1e-7 && piece.top <= witness.top + 1e-7)).toBe(true)
      for (const witness of geometry.bottomInk!) expect(pieces.some(piece => Math.abs(piece.left - witness.left) < 1e-7 && Math.abs(piece.right - witness.right) < 1e-7
        && Math.abs(piece.top - witness.top) < 1e-7 && Math.abs(piece.bottom - witness.bottom) < 1e-7)).toBe(true)
    }
  }
})


it('matches complete three-tier engraving when deferred row proofs are enabled', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '{text="Test"}{lg}1~ 1~ 1^{tr}{/} | {cresc}1 2 3 4{/} | '.repeat(24))
  const timings: Record<string, number> = {}
  for (const width of [606, 720]) {
    const options = {width, pageMargin: 0, textMeasurer: fontDesignMeasurer()!}
    const complete = layoutNativeScore(document, {...options, paged: true})
    const measured = PreparedNumberedNotationScore.measure(document, options, timings)
    expect(measured.pageCount).toBe(complete.pages.length)
    expect(measured.systemCount).toBe(complete.systems.length)
    expect(measured.quality).toEqual(nativeLayoutQuality(complete))
  }
  expect(timings.directionalPageBoundChecks).toBeGreaterThan(0)
  // Fixed bar gaps change which candidates lose on the lower bound; this
  // fixture must still check the bound and match complete engraving exactly.
  expect(timings.directionalPageBoundPrunes ?? 0).toBeLessThanOrEqual(timings.directionalPageBoundChecks!)
})


it('retains exact numbered winners when fixed-plan vertical-cost proofs are bypassed', () => {
  for (const [lyrics, width] of [['', 648], ['\nL: ' + '春 夏 秋 冬 '.repeat(16), 534]] as const) {
    const document = parseM3NDocument('{4/4}\nN: ' +
      '{text="轻柔"}([123:2]) 4 5 6 |{br} '.repeat(8) + '(1 3) (5 1e) (3e 5e) (1ee 3ee) | '.repeat(8) + lyrics)
    const options = {width, pageMargin: 0, textMeasurer: fontDesignMeasurer()}
    const reference = PreparedNumberedNotationScore.measure(document, options)
    const bound = {width: width + 6, quality: 1 / (1 + reference.quality.totalCost + scorePageCost(reference.pageCount))}
    const timings: Record<string, number> = {}
    const measured = withScoreWidthCandidatePolicy({widthBound: bound}, () => PreparedNumberedNotationScore.measure(document, options, timings))
    expect(measured.quality).toEqual(reference.quality)
    expect(measured.pageCount).toBe(reference.pageCount)
    const spy = vi.spyOn(pageBounds, 'scoreCorePageCostCanWin').mockReturnValue(true)
    try {
      const unpruned = withScoreWidthCandidatePolicy({widthBound: bound}, () => PreparedNumberedNotationScore.measure(document, options))
      expect(unpruned.quality).toEqual(measured.quality)
      expect(unpruned.pageCount).toBe(measured.pageCount)
      expect(unpruned.renderPaged()).toEqual(measured.renderPaged())
    } finally { spy.mockRestore() }
  }
  const document = parseM3NDocument('{4/4}\nN: ' + '1 3 5 1e |{br} '.repeat(18))
  const options = {width: 534, pageMargin: 0, textMeasurer: fontDesignMeasurer()}
  const reference = PreparedNumberedNotationScore.measure(document, options)
  expect(reference.quality.verticalCost).toBeGreaterThan(0)
  const maximumCost = reference.quality.totalCost + scorePageCost(reference.pageCount) - reference.quality.verticalCost / 2
  const timings: Record<string, number> = {}
  expect(() => withScoreWidthCandidatePolicy({widthBound: {width: 534, quality: 1 / (1 + maximumCost)}},
    () => PreparedNumberedNotationScore.measure(document, options, timings))).toThrow('cannot improve')
  // The smaller hard row gap can leave the lower bound inconclusive. Its
  // cached proof must still be consulted before exact geometry rejects it.
  expect(timings.fixedPlanPageBoundCacheHits).toBeGreaterThan(0)
})
