import { parseM3NDocument } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { nativeHorizontalSpacing, nativeInheritedLineWidth, nativeRhythmicSpacing, type NativeHorizontalSpacing } from './native-horizontal.js'
import { layoutNativeScore } from './native-layout.js'
import { nativeLayoutQuality } from './native-quality.js'
import { DefaultTextMeasurer } from './native-measure.js'

const previous: NativeHorizontalSpacing = { minimumWidth: 400, stretchWeight: 10 }
const quarters = '1 2 3 4 | '
// Keep this partition family fixed to isolate ending geometry. Adjacent-row
// selection and its materialized output are covered by spacing/lyric regressions.
const options = { width: 800, paged: false, neighboringRows: false, textMeasurer: new DefaultTextMeasurer() }

describe('short final rows', () => {
  it('inherits surplus per rhythm weight without scaling glyphs or minimum clearances', () => {
    expect(nativeInheritedLineWidth({ minimumWidth: 100, stretchWeight: 2 }, 800, previous, 800)).toBe(180)
  })

  it('keeps middle-band rows open when filling would greatly increase preceding stretch', () => {
    expect(nativeInheritedLineWidth({ minimumWidth: 400, stretchWeight: 2 }, 800, previous, 800)).toBe(480)
    expect(nativeInheritedLineWidth({ minimumWidth: 400.01, stretchWeight: 2 }, 800, previous, 800)).toBe(480.01)
    // Longer final rows keep their inherited rhythm spacing as well.
    expect(nativeInheritedLineWidth({ minimumWidth: 300, stretchWeight: 5 }, 800, previous, 800)).toBe(500)
  })

  it('falls back to the available width when inherited stretch would overflow', () => {
    expect(nativeInheritedLineWidth({ minimumWidth: 100, stretchWeight: 30 }, 800, previous, 800)).toBe(800)
    expect(nativeInheritedLineWidth({ minimumWidth: 120, stretchWeight: 4 }, 400, { minimumWidth: 320, stretchWeight: 8 }, 640)).toBe(280)
  })

  it('does not invent surplus when the preceding row has no elastic gaps', () => {
    expect(nativeInheritedLineWidth({ minimumWidth: 100, stretchWeight: 2 }, 800, { minimumWidth: 200, stretchWeight: 0 }, 800)).toBe(100)
  })

  it('inherits equal cell widths but reserves wider current music and checks overflow', () => {
    const equalPrevious = { ...previous, equalCells: { count: 4, tailRight: 5 } }
    const current = { minimumWidth: 120, stretchWeight: 2, equalCells: { count: 1, tailRight: 10 } }
    expect(nativeInheritedLineWidth(current, 805, equalPrevious, 805)).toBe(210)
    expect(nativeInheritedLineWidth({ ...current, minimumWidth: 250 }, 805, equalPrevious, 805)).toBe(250)
    expect(nativeInheritedLineWidth({ ...current, equalCells: { count: 5, tailRight: 10 } }, 805, equalPrevious, 805)).toBe(805)
  })

  it('places a genuinely short terminal bar within the inherited comfort band', () => {
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: ${quarters.repeat(4)} {br} 5 6 7 1e |||`), options)
    expect(layout.systems).toHaveLength(2)
    const [first, last] = layout.systems.map(system => system.measures)
    expect(layout.systems[1]!.unitRhythmicGap).toBeCloseTo(Math.max(16, Math.min(24, layout.systems[0]!.unitRhythmicGap!)), 8)
    expect(first!.at(-1)!.end).toBeCloseTo(768, 8)
    expect(last!.at(-1)!.end - 32).toBeLessThanOrEqual(736 * .6)
  })

  it.each([false, true])('keeps all intermediate page endings full and only shortens the score ending, equal=%s', equalMeasures => {
    const source = `{4/4}\nN: ${Array(40).fill(`${quarters.repeat(4)} {br}`).join(' ')} 5 6 7 1e |||`
    const layout = layoutNativeScore(parseM3NDocument(source), { ...options, width: 600, paged: true, equalMeasures })
    expect(layout.pages.length).toBeGreaterThan(1)
    const last = layout.systems.at(-1)!
    for (const system of layout.systems.slice(0, -1)) expect(system.measures.at(-1)!.end).toBeCloseTo(568, 6)
    expect(last.measures.at(-1)!.end - 32).toBeLessThanOrEqual(536 * .6)
    if (equalMeasures) {
      const gaps = layout.systems.slice(0, -1).map(system => system.unitRhythmicGap!)
      expect(last.unitRhythmicGap).toBeCloseTo(Math.max(16, Math.min(24, gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length)), 8)
    }
  })

  it.each([false, true])('scores the chosen tail geometry rather than a full-width trial, paged=%s', paged => {
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: ${quarters.repeat(4)} {br} 5 6 7 1e |||`), { ...options, paged })
    const last = layout.systems.at(-1)!
    const drawnWidth = last.measures.at(-1)!.end - layout.margin
    expect(drawnWidth).toBeCloseTo(last.targetWidth!, 8)
    expect(drawnWidth).toBeLessThan(last.availableWidth!)
    expect(last.rhythmicGaps).toEqual(nativeRhythmicSpacing(last.measures, layout.options, drawnWidth).gaps.map(gap => expect.closeTo(gap, 8)))
    const full = nativeRhythmicSpacing(last.measures, layout.options, last.availableWidth!).gaps
    expect(last.rhythmicGaps).not.toEqual(full)
    expect(last.fullWidthRhythmicGaps).toEqual(full)
  })

  it('keeps full-width ranking costs independent of the displayed ending width', () => {
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: ${quarters.repeat(4)} {br} 5 6 7 1e |||`), options)
    const before = nativeLayoutQuality(layout), last = layout.systems.at(-1)!
    last.targetWidth = last.availableWidth! / 2
    last.unitRhythmicGap = 8; last.rhythmicGaps = [8]
    const after = nativeLayoutQuality(layout)
    expect(after.spacingCost).toBe(before.spacingCost)
    expect(after.totalCost).toBe(before.totalCost)
    expect(after.renderedSpacingCost).not.toBe(before.renderedSpacingCost)
  })

  it('keeps the existing full-width fallback for a score with no preceding row', () => {
    const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||'), options)
    expect(layout.systems).toHaveLength(1)
    expect(layout.systems[0]!.measures.at(-1)!.end).toBeCloseTo(768, 8)
  })

  it.each([false, true])('shortens named-section endings with the same horizontal layout in both display modes, equal=%s', equalMeasures => {
    const source = `{4/4}\n===A\nN: ${quarters.repeat(4)} {br} 5 6 7 1e |\n===B\nN: ${quarters.repeat(4)} {br} 5 6 7 1e |||`
    const layouts = [false, true].map(paged => layoutNativeScore(parseM3NDocument(source), { ...options, paged, equalMeasures }))
    for (const layout of layouts) {
      expect(layout.systems).toHaveLength(4)
      for (const index of [0, 2]) expect(layout.systems[index]!.measures.at(-1)!.end).toBeCloseTo(768, 8)
      for (const index of [1, 3]) {
        const current = layout.systems[index]!, preceding = layout.systems[index - 1]!
        expect(current.unitRhythmicGap).toBeCloseTo(Math.max(16, Math.min(24, preceding.unitRhythmicGap!)), 8)
        expect(current.measures.at(-1)!.end - 32).toBeLessThanOrEqual(736 * .6)
      }
    }
    expect(layouts[0]!.projection.glyphs.map(glyph => glyph.x)).toEqual(layouts[1]!.projection.glyphs.map(glyph => glyph.x))
  })

  it('keeps single-row sections full instead of inheriting from another section', () => {
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\n===A\nN: ${quarters.repeat(4)} |\n===B\nN: 5 6 7 1e |||`), options)
    expect(layout.systems).toHaveLength(2)
    for (const system of layout.systems) expect(system.measures.at(-1)!.end).toBeCloseTo(768, 8)
  })

  it.each(['{br}', '{br}\n---\nN:'])('keeps a short intermediate row full at a plain boundary: %s', boundary => {
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: ${quarters.repeat(4)} {br} 5 6 7 1e | ${boundary} ${quarters.repeat(4)} |||`), options)
    expect(layout.systems.length).toBeGreaterThanOrEqual(3)
    expect(layout.systems[1]!.measures.at(-1)!.end).toBeCloseTo(768, 8)
  })

  it('does not invent stretch pressure from a preceding row with only one event', () => {
    const layout = layoutNativeScore(parseM3NDocument('{1/4}\nN: 1 | {br} ((1 2 3 4)) |||'), options)
    expect(layout.systems).toHaveLength(2)
    const current = nativeHorizontalSpacing(layout.systems[1]!.measures, layout.options)
    const preceding = nativeHorizontalSpacing(layout.systems[0]!.measures, layout.options)
    expect(preceding.stretchWeight).toBe(0)
    expect(layout.systems[1]!.measures.at(-1)!.end).toBeCloseTo(32 + current.minimumWidth, 8)
    for (const glyph of layout.projection.glyphs) expect(glyph.x + glyph.musicRight!).toBeLessThan(768)
  })

  it('measures the actual constraints for parallel voices and rigid multi-rests', () => {
    const source = `{4/4}\nN: ${quarters.repeat(4)} {br} {rest=3} |||\nB: ${quarters.repeat(4)} {br} {rest=3} |||`
    const layout = layoutNativeScore(parseM3NDocument(source), options)
    const last = layout.systems.at(-1)!, spacing = nativeHorizontalSpacing(last.measures, layout.options)
    const previous = nativeHorizontalSpacing(layout.systems.at(-2)!.measures, layout.options)
    expect(last.measures.at(-1)!.end - 32).toBeCloseTo(nativeInheritedLineWidth(spacing, 736, previous, 736), 6)
    expect(last.measures.at(-1)!.end - 32).toBeGreaterThanOrEqual(spacing.minimumWidth)
  })
})
