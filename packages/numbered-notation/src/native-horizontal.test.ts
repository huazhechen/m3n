import { parseM3NDocument } from '@m3n/notation';
import { describe, expect, it } from 'vitest';
import { cacheNativeHorizontal, nativeCandidateMinimumWidths, measureNativeHorizontal, nativeBarMetrics, nativeHorizontalSpacing, nativeRhythmicSpacing, nativeUnitRhythmicGap, placeNativeCoreHorizontal, placeNativeHorizontal, type NativeHorizontalTemplates } from './native-horizontal.js';
import { layoutNativeScore } from './native-layout.js';
import { DefaultTextMeasurer, type TextMeasurer } from './native-measure.js';
import { cloneNativeProjection, projectNativeScore } from './native-model.js';
import { lyricSpacing } from './lyric-spacing.js';
import { nativeLayoutQuality } from './native-quality.js';
import { nativeSvgInk } from './native-ink.js';
// Barlow advance widths with deterministic offline em-height estimates.
// inkBottom distinguishes that estimate's blank tail from a real descender.
// Ordinary prose is irrelevant to these examples' horizontal music positions.
const measurer: TextMeasurer = { measureText(text, style) { return { w: style.fontSize === 24 && text === '0' ? 11.154037475585938 * 24 / 22 : text.length * style.fontSize * 0.58, h: style.fontSize, baseline: style.fontSize * 0.8, inkBottom: style.fontSize * 0.8 }; } };
// Coordinate regressions use explicit fixed spacing; adaptive selection is tested separately.
// Deterministic coordinates below use a smaller minimum clearance.
// Other geometry regressions fix the compact 9px spacing.
const narrowSpacing = { minimumNoteGap: 6.6, minimumNoteGapFloor: 2.2 };
const layout = (source: string, width = 800, spacing = {}) => layoutNativeScore(parseM3NDocument(source), { width, paged: false, textMeasurer: measurer, minimumNoteGap: 9, ...spacing });
describe('native spacing and measured note envelopes', () => {
    it.each(['1 2 | 3 4 |||', '||: 1 2 | 3 4 :||'])('keeps both bar clearances fixed and scores only note intervals: %s', notes => {
        const projection = projectNativeScore(parseM3NDocument(`{4/4}\nN: ${notes}`), { textMeasurer: measurer });
        const options = { minimumNoteGap: 12 };
        const minimum = nativeHorizontalSpacing(projection.measures, options).minimumWidth;
        const expected = [12, 12];
        placeNativeHorizontal(projection.measures, options, 0, minimum);
        const [left, right] = projection.measures;
        const beforeBar = left!.barX! - nativeBarMetrics('single').anchor - left!.columns[1]!.glyphs[0]!.x - left!.columns[1]!.glyphs[0]!.musicRight!;
        const afterBar = right!.columns[0]!.glyphs[0]!.x - right!.columns[0]!.glyphs[0]!.musicLeft! - left!.barX! - (nativeBarMetrics('single').width - nativeBarMetrics('single').anchor);
        expect(beforeBar).toBeCloseTo(12, 8);
        expect(afterBar).toBeCloseTo(12, 8);
        expect(nativeRhythmicSpacing(projection.measures, options, minimum).gaps)
            .toEqual(expected.map(() => expect.closeTo(12, 8)));
        const weight = expected.reduce((sum, gap) => sum + gap / 12, 0);
        expect(nativeRhythmicSpacing(projection.measures, options, minimum + weight * 20).gaps)
            .toEqual(expected.map(() => expect.closeTo(32, 8)));
        placeNativeHorizontal(projection.measures, options, 0, minimum + 240);
        expect(left!.barX! - nativeBarMetrics('single').anchor - left!.columns[1]!.glyphs[0]!.x - left!.columns[1]!.glyphs[0]!.musicRight!).toBeCloseTo(12, 8);
        expect(right!.columns[0]!.glyphs[0]!.x - right!.columns[0]!.glyphs[0]!.musicLeft! - left!.barX! - (nativeBarMetrics('single').width - nativeBarMetrics('single').anchor)).toBeCloseTo(12, 8);
    });
    it('reuses equal-cell solutions across widths without sharing placement targets', () => {
        const document = parseM3NDocument('{4/4}\nN: 1 2 3 4 | (5 6) 7 1 2 | 3 4 5 6 |||\nB: 1 - - - | 2 - - - | 3 - - - |||');
        const base = projectNativeScore(document, { textMeasurer: measurer });
        const templates: NativeHorizontalTemplates = new Map();
        for (const width of [640, 528, 768, 640]) {
            const options = { minimumNoteGap: 8, equalMeasures: true };
            const cached = cloneNativeProjection(base), plain = cloneNativeProjection(base);
            cacheNativeHorizontal(options, templates);
            expect(nativeHorizontalSpacing(cached.measures, options)).toEqual(nativeHorizontalSpacing(plain.measures, { ...options }));
            expect(nativeUnitRhythmicGap(cached.measures, options, width)).toBe(nativeUnitRhythmicGap(plain.measures, { ...options }, width));
            placeNativeHorizontal(cached.measures, options, 13, width);
            placeNativeHorizontal(plain.measures, { ...options }, 13, width);
            expect(cached.measures).toEqual(plain.measures);
            expect(base.glyphs.every(glyph => glyph.x === 0)).toBe(true);
        }
    });
    it('uses the same rhythmic clearance before and after a full placement is cached', () => {
        const document = parseM3NDocument('{4/4}\nN: (1 2 3 4) 5 6 | 7 1 2 3 |||\nL: a b c d e f | g h i j');
        const { measures } = projectNativeScore(document, { textMeasurer: measurer });
        for (const equalMeasures of [false, true]) {
            const options = { minimumNoteGap: 6, equalMeasures };
            cacheNativeHorizontal(options, new Map());
            for (const width of [240, 480, 720]) {
                const clearance = nativeUnitRhythmicGap(measures, options, width);
                expect(clearance).toBe(nativeRhythmicSpacing(measures, options, width).gap);
                expect(nativeUnitRhythmicGap(measures, options, width)).toBe(clearance);
            }
        }
    });
    it('matches all four note centres and the flush final bar of an unadorned system', () => {
        const result = layout('{4/4}\nN: 1 2 3 4 |||', 800, narrowSpacing);
        const first = 38.084020441228695;
        const final = 762.7 - nativeBarMetrics('end').anchor - 12 - result.projection.glyphs.at(-1)!.musicRight!;
        const expected = Array.from({ length: 4 }, (_, i) => first + (final - first) * i / 3);
        result.projection.glyphs.forEach((glyph, index) => expect(glyph.x).toBeCloseTo(expected[index]!, 6));
        expect(result.projection.measures[0]!.barX).toBeCloseTo(762.7, 6);
        expect(result.projection.glyphs[0]!.y).toBeCloseTo(91.96, 6);
    });
    it('reserves dots for dotted values and gives a plain eighth no phantom dot space', () => {
        const result = layout('{4/4}\nN: (1 2) 3. (4) 5 |||');
        const [eighth, , dotted] = result.projection.glyphs;
        expect(eighth!.right).toBeCloseTo(6.084020441229, 6);
        expect(dotted!.right).toBeCloseTo(12.564020441229, 6);
    });
    it('reserves accidentals on the left of the number without widening its right edge', () => {
        const result = layout('{4/4}\nN: 1# 2 3 4 |||');
        const first = result.projection.glyphs[0]!;
        expect(first.left).toBeGreaterThan(6.084020441229);
        expect(first.right).toBeCloseTo(6.084020441229, 6);
    });
    it('fits stacked chord tones by their actual octave-dot envelopes', () => {
        const result = layout('{4/4}\nN: 1 2 3 4 |||\nB: [1d3d5d:h]^^ |||');
        const bass = result.projection.glyphs.find(glyph => glyph.staff === 'bass')!;
        bass.pitchOffsets!.forEach((offset, index) => expect(offset).toBeCloseTo([0, -28.56, -57.12][index]!, 6));
        const lanes = result.systems[0]!.lanes;
        expect(lanes[1]!.y - lanes[0]!.y).toBeCloseTo(96.12, 6);
    });
    it('counts the repeat opening once across a section boundary', () => {
        // Keep this regression independent of song edits that remove local repeats.
        const source = '{4/4}\nN: ' + Array(9).fill('(5 6) 6~ 6^ |').join(' ')
            + '\n---\nN: ||: 0 0 (0 3) (6 7) | (1e 3) (1e 7~) (7 6) (5 6~) |';
        const result = layout(source, 800, narrowSpacing);
        // The repeat opening is included once; sustain widths include both round caps.
        const boundary = result.projection.measures[8]!;
        expect(boundary.minimumEnd! - boundary.minimumStart!).toBeCloseTo(88.73683337729949, 5);
        const opening = result.projection.measures[9]!;
        expect(opening.minimumEnd! - opening.minimumStart!).toBeCloseTo(152.22542352499693, 5);
        expect(result.systems.map(system => system.measures.length)).toEqual([6, 5]);
    });
    it.each([[6, 0], [12, 2], [18, 4]])('uses lyric pair gaps instead of accumulating music clearance at minimum gap %s', (minimumNoteGap, pairGap) => {
        const textMeasurer: TextMeasurer = { measureText(text, style) {
                return { w: text === '0' ? 11.154 : [...text].length * 20, h: style.fontSize, baseline: style.fontSize * 0.8 };
            } };
        const measure = (count: number) => {
            const document = parseM3NDocument(`{4/4}\nN: ${Array(count).fill('1').join(' ')} |||\nL: ${Array(count).fill('(春风)').join(' ')}`);
            const projection = projectNativeScore(document, { textMeasurer });
            measureNativeHorizontal(projection.measures, { minimumNoteGap, minimumLyricGap: pairGap });
            return projection.measures[0]!;
        };
        const two = measure(2), three = measure(3);
        // Lyric ink and minimum music clearance occupy the same space.
        expect(three.minimum - two.minimum).toBeCloseTo(2 * (20 + 0.4 * lyricSpacing.fontSize / 18.04) + pairGap, 5);
    });
    it.each(['before', 'after'])('measures each forced row independently of adjacent springs (%s break)', kind => {
        const phrase = '||: 1 2 3 4 | 5 6 7 1e :||';
        const document = parseM3NDocument(`{4/4}\nN: 1 2 3 4 | ${phrase}`);
        const measures = [...document.parts.values()][0]!.melody;
        if (kind === 'before')
            measures[1]!.breakBefore = true;
        else
            measures[0]!.breakAfter = true;
        const combined = layoutNativeScore(document, { width: 800, paged: false, textMeasurer: measurer, minimumNoteGap: 9 });
        const isolated = layout(`{4/4}\nN: ${phrase}`);
        for (const [index, expected] of isolated.projection.measures.entries()) {
            const actual = combined.projection.measures[index + 1]!;
            expect(actual.minimum).toBeCloseTo(expected.minimum, 8);
            expect(actual.minimumStart).toBeCloseTo(expected.minimumStart!, 8);
        }
    });
    it.each([false, true])('keeps section frame clearance rigid with equal measures=%s', equalMeasures => {
        for (const [next, width] of [['repeat', 320], ['key', 600], ['note', 800]] as const) {
            const prefix = next === 'repeat' ? '||: ' : next === 'key' ? '{key=A} ' : '';
            const source = `{4/4}\nN: 1 2 3 4 |\n===Intro\nN: ${prefix}1 2 3 4 | 5 6 7 1e |`;
            const result = layout(source, width, { equalMeasures });
            const measure = result.projection.measures[1]!, first = measure.columns[0]!.glyphs[0]!;
            const heading = first.controls.find(control => control.kind === 'section')!;
            const key = first.controls.find(control => control.kind === 'key');
            const left = next === 'repeat' ? measure.openingBarX! - nativeBarMetrics('rptstart').anchor
                : next === 'key' ? key!.x! + Math.min(...key!.ink.map(ink => ink.left))
                : first.x - first.inkLeft!;
            expect(left - heading.x! - heading.width).toBeCloseTo(12, 8);
            // Minimum-width measurement must reserve the same rigid edge.
            const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: measurer });
            measureNativeHorizontal(projection.measures, { minimumNoteGap: 9 });
            expect(projection.measures[1]!.minimum).toBeCloseTo(measure.minimum, 8);
        }
    });
    it.each([320, 640, 800])('keeps inline labels clear of instrumental parentheses at %ipx', width => {
        const source = '{4/4}\nN: 1 2 3 4 |\n===Instrument\nN: {inst}(1 2) 3 4 5{/} |';
        for (const equalMeasures of [false, true]) {
            const result = layout(source, width, { equalMeasures });
            const glyph = result.projection.glyphs.find(g => g.controls.some(c => c.kind === 'section'))!;
            const heading = glyph.controls.find(c => c.kind === 'section')!;
            const system = result.systems.find(s => s.measures.some(m => m.columns.some(c => c.glyphs.includes(glyph))))!;
            const relation = system.relations.find(r => r.kind === 'inst')!;
            const left = nativeSvgInk(system.relationLayout!.get(relation)!.svg, result.measurer).left;
            expect(left - heading.x! - heading.width).toBeCloseTo(12, 8);
        }
    });
    it('keeps inline labels 12px from their following symbol', () => {
        const source = '{4/4}\n===A\nN: 1 2 3 4 |\n===B\nN: {key=G}1 2 3 4 |\n===C\nN: ||: 1 2 3 4 :||\n===Coda\nN: 1 2 3 4 |||';
        const width = 700;
        const result = layout(source, width);
        const headings = result.projection.glyphs.flatMap(glyph => glyph.controls.filter(control => control.kind === 'section').map(control => ({ glyph, control })));
        expect(headings.map(({ control }) => control.text)).toEqual(['A', 'B', 'C', 'Coda']);
        for (const { glyph, control } of headings) {
            const measure = result.projection.measures.find(measure => measure.columns.some(column => column.glyphs.includes(glyph)))!;
            const key = glyph.controls.find(control => control.kind === 'key');
            const left = measure.openingBarX !== undefined ? measure.openingBarX - nativeBarMetrics('rptstart').anchor
                : key ? key.x! + Math.min(...key.ink.map(ink => ink.left)) : glyph.x - glyph.inkLeft!;
            expect(left - control.x! - control.width).toBeCloseTo(12, 8);
        }
    });
});

it('measures physical clearance independently of spacing floors with a constant bar gap, without changing placement', () => {
  const source = '{4/4}\nN: 1 2 3 4 |||'
  const tight = layout(source, 600, { minimumNoteGap: 8 })
  const loose = layout(source, 600, { minimumNoteGap: 16 })
  const a = tight.systems[0]!, b = loose.systems[0]!
  const snapshot = tight.projection.glyphs.map(g => g.x)
  const gap = nativeUnitRhythmicGap(a.measures, tight.options, 500)!
  expect(gap).toBeCloseTo(nativeUnitRhythmicGap(b.measures, loose.options, 500)!, 8)
  expect(nativeUnitRhythmicGap(a.measures, tight.options, 600)!).toBeGreaterThan(gap)
  const samples = nativeRhythmicSpacing(a.measures, tight.options, 500).gaps
  expect(samples.length).toBeGreaterThan(1)
  expect(samples).toEqual(nativeRhythmicSpacing(b.measures, loose.options, 500).gaps.map(value => expect.closeTo(value, 8)))
  expect(tight.projection.glyphs.map(g => g.x)).toEqual(snapshot)
})

it('keeps width-ranking row costs on full-width rows', () => {
  const result = layout('{4/4}\nN: 1 2 3 4 | {br} 5 6 7 1e |||', 600)
  expect(result.systems).toHaveLength(2)
  result.systems[0]!.fullWidthRhythmicGaps = [6]
  result.systems[1]!.fullWidthRhythmicGaps = [12, 18, 24]
  for (const system of result.systems) system.fullWidthRhythmicGap = 18
  const quality = nativeLayoutQuality(result)
  expect(quality.spacingCrampedCost).toBeCloseTo(16 / Math.SQRT2)
  expect(quality.spacingExpandedCost).toBe(0)
})

it.each([false,true])('rebinds cached control and note targets across widths, equal=%s',equalMeasures=>{
 const document=parseM3NDocument('{4/4}\nN: 1# 2 {key=G}3 4 | 5 6 7 1e |||\nB: 1d 2d 3d 4d | 5d 6d 7d 1 |||')
 const base=projectNativeScore(document,{textMeasurer:measurer}),templates:NativeHorizontalTemplates=new Map()
 for(const width of [528,648,768,552,648]){
  const options={minimumNoteGap:8,equalMeasures}
  const cached=cloneNativeProjection(base),fresh=cloneNativeProjection(base)
  cacheNativeHorizontal(options,templates)
  measureNativeHorizontal(cached.measures,options)
  measureNativeHorizontal(fresh.measures,{...options})
  expect(cached.measures).toEqual(fresh.measures)
  placeNativeHorizontal(cached.measures,options,12,width)
  placeNativeHorizontal(fresh.measures,{...options},12,width)
  expect(cached.measures).toEqual(fresh.measures)
  expect(base.glyphs.every(glyph=>glyph.x===0)).toBe(true)
 }
})

it.each([false,true])('core-bound placement matches full music coordinates without mutating template targets, equal=%s',equalMeasures=>{
  const source='{4/4}\nN: 1# 2 {key=G}3 4 | 5 6 7 1e |||\nB: 1d 2d 3d 4d | 5d 6d 7d 1 |||'
  for(const minimumNoteGap of [8,16]) {
    const base=projectNativeScore(parseM3NDocument(source),{textMeasurer:measurer})
    const templates:NativeHorizontalTemplates=new Map()
    const options={minimumNoteGap,equalMeasures}
    cacheNativeHorizontal(options,templates)
    const minimum=nativeHorizontalSpacing(base.measures,options).minimumWidth
    const unplaced=structuredClone(base)
    for(const width of [minimum,528,720,552]) {
      const fast=cloneNativeProjection(base),full=cloneNativeProjection(base)
      placeNativeCoreHorizontal(fast.measures,options,width)
      placeNativeHorizontal(full.measures,{...options},0,width)
      expect(fast.measures.map(measure=>measure.columns.map(column=>({x:column.x,glyphs:column.glyphs.map(glyph=>glyph.x)}))))
        .toEqual(full.measures.map(measure=>measure.columns.map(column=>({x:column.x,glyphs:column.glyphs.map(glyph=>glyph.x)}))))
      expect(base).toEqual(unplaced)
    }
  }
})

it('leaves a row without internal springs compact and without rhythm samples', () => {
  const projection = projectNativeScore(parseM3NDocument('{1/4}\nN: 1 | 2 |||'), { textMeasurer: measurer })
  const options = { minimumNoteGap: 8 }
  const spacing = nativeHorizontalSpacing(projection.measures, options)
  expect(spacing.stretchWeight).toBe(0)
  placeNativeHorizontal(projection.measures, options, 0, spacing.minimumWidth)
  const compact = projection.measures.map(m => [m.barX, ...m.columns.map(c => c.x)])
  placeNativeHorizontal(projection.measures, options, 0, spacing.minimumWidth + 200)
  expect(projection.measures.map(m => [m.barX, ...m.columns.map(c => c.x)])).toEqual(compact)
  expect(nativeRhythmicSpacing(projection.measures, options, spacing.minimumWidth + 200)).toEqual({ comfortWidth: spacing.minimumWidth, gap: undefined, gaps: [], visualDensityCost: 0 })
})


it.each([false, true])('reuses plain passage cells with exact independent row-width parity at every endpoint, equal=%s', equalMeasures => {
  for (const source of [
    '{4/4}\nN: 1 2 3 4 :||: 5 6 7 1e |||',
    '{4/4}\nN: (1d# 2ee) 3 4 | ([765:2]) 4 3 2 | {lg}5 6 7 1e{/} | 2 3# 4 5 |||',
    '{3/4}\nN: ||: 1 2 3 | 4 5 6 | 7 1e 2e :|||',
    '{3/4}\nN: 1 2 3 ||: 4 5 6 | 7 1e 2e :|||',
    '{3/4}\nN: 1 2 3 | 4 5 6 |\n---\nN: ||: 7 1e 2e | 3 2 1 :|||',
    '{3/4}\nN: ||: 1 2 3 :|| ||: 4 5 6 | 7 1e 2e :|||',
    '{4/4}\nN: 1^~ 1 2 | {text="轻柔"}3 4 5 6 | 7d 1 2 3 |||',
    '{4/4}\nN: 1 2 3 4 | {key=G}{120qpm}5 6 7 1e | {3/4}1 2 3 |||',
  ]) for (const minimumNoteGap of [8, 12, 16]) for (const minimumNoteGapFloor of [0, 5]) {
    const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: new DefaultTextMeasurer() })
    const measures = projection.measures
    const options = { minimumNoteGap, minimumNoteGapFloor, equalMeasures }
    expect(nativeCandidateMinimumWidths(measures, options)).toBeUndefined()
    const templates = new Map()
    cacheNativeHorizontal(options, templates)
    const minimum = nativeCandidateMinimumWidths(measures, options)!
    expect(minimum).toBeDefined()
    const before = measures.flatMap(m => m.columns.map(c => c.x))
    for (let first = 0; first < measures.length; first++) for (let last = first; last < measures.length; last++) {
      expect(minimum(first, last)).toBe(nativeHorizontalSpacing(measures.slice(first, last + 1), { minimumNoteGap, minimumNoteGapFloor, equalMeasures }).minimumWidth)
    }
    // A read-only template can be rebound to another private projection.
    const cloned = cloneNativeProjection(projection).measures
    const other = { minimumNoteGap, minimumNoteGapFloor, equalMeasures }
    cacheNativeHorizontal(other, templates)
    const rebound = nativeCandidateMinimumWidths(cloned, other)!
    expect(rebound(0, measures.length - 1)).toBe(minimum(0, measures.length - 1))
    expect(measures.flatMap(m => m.columns.map(c => c.x))).toEqual(before)
  }
})

it.each([false, true])('retains independent candidate preparation for context-sensitive passages, equal=%s', equalMeasures => {
  for (const source of [
    '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: 春 夏 秋 冬 山 川 天 地',
    '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nB: 1d 2d 3d 4d | 5d 6d 7d 1 |||',
    '{4/4}\nN: {rest=2} | 1 2 3 4 |||',
  ]) {
    const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: new DefaultTextMeasurer() })
    const options = { minimumNoteGap: 8, equalMeasures }
    cacheNativeHorizontal(options, new Map())
    expect(nativeCandidateMinimumWidths(projection.measures, options)).toBeUndefined()
  }
})


it('retains every line candidate and selected partition when passage reuse is enabled', async () => {
  const { breakMeasures } = await import('./native-line-graph.js')
  const sources = [
    '{4/4}\nN: ' + '(1d# 2ee) 3 4 | ([765:2]) 4 3 2 | '.repeat(5) + '{br}{key=G}5 6 7 1e | 2 3# 4 5 |||',
    '{3/4}\nN: ||: 1 2 3 | 4 5 6 :||: 7 1e 2e | 3 2 1 :|||',
    '{3/4}\nN: 1 2 3 ||: 4 5 6 | 7 1e 2e :|||',
    '{3/4}\nN: 1 2 3 |\n---\nN: ||: 4 5 6 | 7 1e 2e :|||',
    '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: 春 夏 秋 冬 山 川 天 地',
  ]
  for (const source of sources) for (const minimumNoteGap of [8, 12, 16]) for (const equalMeasures of [false, true]) {
    const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: new DefaultTextMeasurer() })
    for (const width of [120, 220, 528, 720]) {
      const reference = breakMeasures(projection.measures, width, { minimumNoteGap, equalMeasures })
      const options = { minimumNoteGap, equalMeasures }
      cacheNativeHorizontal(options, new Map())
      const reused = breakMeasures(projection.measures, width, options, undefined, undefined, new Map())
      expect(reused.candidates).toEqual(reference.candidates)
      expect(reused.ends).toEqual(reference.ends)
      expect(reused.lines.map(line => line.density)).toEqual(reference.lines.map(line => line.density))
    }
  }
})

it('counts shared music columns once across numbered barlines', () => {
    const source = '{4/4}\nN: 1 2 3 4 | 5 6 7 1 |\nB: 1 2 3 4 | 5 6 7 1 |';
    const { measures } = projectNativeScore(parseM3NDocument(source), { textMeasurer: measurer });
    const options = { minimumNoteGap: 6, width: 1200 };
    const width = nativeHorizontalSpacing(measures, options).minimumWidth;
    placeNativeHorizontal(measures, options, 0, width);
    const xs = measures.flatMap(m => m.columns.map(c => c.x!));
    expect(xs).toHaveLength(8);
    const advance = (xs[7]! - xs[0]!) * 640 / (7 * options.width);
    expect(nativeRhythmicSpacing(measures, options, width).visualDensityCost).toBeCloseTo((17 - advance) ** 2 / 16, 8);
});

it('credits the accidental against rhythmic stretch while retaining its full minimum width', () => {
    const options = { textMeasurer: measurer, minimumNoteGap: 9 };
    const projection = projectNativeScore(parseM3NDocument('{4/4}\nN: 1 2# 3 4 |||'), options);
    const minimum = nativeHorizontalSpacing(projection.measures, options).minimumWidth;
    const advances = (extra: number) => {
        const copy = cloneNativeProjection(projection);
        placeNativeHorizontal(copy.measures, options, 0, minimum + extra);
        return copy.glyphs.slice(1).map((glyph, i) => glyph.x - copy.glyphs[i]!.x);
    };
    const hard = advances(0), tight = advances(1), loose = advances(120);
    expect(hard[0]!).toBeGreaterThan(hard[1]!);
    expect(tight[0]).toBeCloseTo(hard[0]!, 8);
    expect(tight[1]!).toBeGreaterThan(hard[1]!);
    expect(loose[0]).toBeCloseTo(loose[1]!, 8);
    expect(loose[1]).toBeCloseTo(loose[2]!, 8);
});

it.each([false, true])('keeps passage slices identical to independently measured rows, equal=%s', equalMeasures => {
  for (const source of [
    '{4/4}\nN: 1 0 2 3 | 4 0 5 6 | (7 1e) 2 3 4 |||\nL1: Morning evening sunshine moonlight morning evening\nL2: 春风吹过田野',
    '{4/4}\nN: 1 2 3 4 :|| ||: 5 6 7 1e | (2 3) 4 5 6 :|||',
    '{4/4}\nN: 1 2 3 4 | {key=G}5 6 7 1e | 3# 4 5 6 |||',
  ]) {
    const { measures } = projectNativeScore(parseM3NDocument(source), { textMeasurer: new DefaultTextMeasurer() })
    const options = { minimumNoteGap: 6, minimumLyricGap: 2, equalMeasures }
    cacheNativeHorizontal(options, new Map())
    measureNativeHorizontal(measures, options)
    for (let i = 0; i < measures.length; i++) for (let end = i + 1; end <= measures.length; end++) {
      const row = measures.slice(i, end)
      expect(nativeHorizontalSpacing(row, options)).toEqual(nativeHorizontalSpacing(row, { ...options }))
      expect(nativeRhythmicSpacing(row, options, 540)).toEqual(nativeRhythmicSpacing(row, { ...options }, 540))
    }
  }
})

it('counts close accidental pairs even when the alteration is in a second voice', () => {
  const options = { minimumNoteGap: 6, width: 640 }
  const density = (bass: string) => {
    const source = '{4/4}\nN: 1 2 3 4 | 5 6 7 1 | 1 2 3 4 | 5 6 7 1 |\nB: ' + bass.repeat(2)
    const { measures } = projectNativeScore(parseM3NDocument(source), { textMeasurer: measurer })
    const width = nativeHorizontalSpacing(measures, options).minimumWidth
    return nativeRhythmicSpacing(measures, options, width).visualDensityCost
  }
  expect(density('1 2# 3 4# | 5 6# 7 1# |')).toBeGreaterThan(density('1 2 3 4 | 5 6 7 1 |'))
})
