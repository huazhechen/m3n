import { prepareStaffLineGraph } from './line-layout.js'
import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasure, createStaffPreparation, staffSpacingWeight, staffRhythmicSpacing, staffSpacingPositions, STAFF_SCALE } from './staff-engine.js'
import { staffGlyphMetrics, staffMusicSize } from './staff-music-font.js'
const measure = () => ({ width: 0, left: 0, right: 0, ascent: 0, descent: 0 })
const model = (music: string, first = false, spacing = .8) => {
  const doc = projectStaffDocument(analyzeM3N(`{4/4}\nN: 1 2 3 4 | ${music}`).score)
  return createStaffMeasure(doc.measures[1]!, first, false, measure, spacing)
}

it.each([
  ['1 2 3 ((4 5 6 7)) |', .25], ['1 2 3 (4 5) |', .5],
  ['1 2 3 4 |', 1], ['1^ 2^ |', Math.SQRT2], ['1^^ |', 2],
] as const)('keeps the right bar gap fixed and stretches the final duration: %s', (music, weight) => {
  for (const tier of scoreLayoutConfig.staff.noteGapCandidates) {
    const m = model(music, false, tier)
    const xs = staffSpacingPositions(m.prepared, tier, 0)
    const stretched = staffSpacingPositions(m.prepared, tier, 80)
    const space = scoreLayoutConfig.staff.space
    const first = xs[0]! - m.metrics.columns[0]!.left
    const last = m.minimum - m.start - m.endInset - xs.at(-1)! - m.metrics.columns.at(-1)!.after
    const final = m.minimum + 80 - m.start - m.endInset - stretched.at(-1)! - m.metrics.columns.at(-1)!.after
    expect(first * STAFF_SCALE).toBeCloseTo(12, 8)
    expect(stretched[0]).toBeCloseTo(xs[0]!, 8)
    expect(last * STAFF_SCALE).toBeCloseTo(Math.max(6, space * tier * weight), 8)
    const data = staffRhythmicSpacing(m.prepared, tier, 0)
    expect(data.gaps).toHaveLength(xs.length)
    expect(data.gaps.at(-1)).toBeCloseTo(last * STAFF_SCALE / (weight < 1 ? Math.sqrt(weight) : weight), 8)
    expect(final - last).toBeCloseTo(80 * Math.min(1, weight) / staffSpacingWeight(m.prepared), 8)
  }
})

it.each([
  ['1^^ |', 1, 2],
  ['1^ 2^ |', 2, 2 * Math.SQRT2],
  ['1^ 2 3 |', 3, Math.SQRT2 ** .75 + 2],
] as const)('caps only surplus allocation in the new reader for %s', (music, capped, uncapped) => {
  const doc = projectStaffDocument(analyzeM3N(`{4/4}\nN: ${music}`).score)
  const prepare = (previous: boolean) => createStaffMeasure(doc.measures[0]!, true, false, measure, .8, 0,
    createStaffPreparation(doc, 0, previous))
  const current = prepare(false), previous = prepare(true)
  expect(current.minimum).toBe(previous.minimum)
  expect(staffSpacingWeight(current.prepared)).toBeCloseTo(capped, 8)
  expect(staffSpacingWeight(previous.prepared)).toBeCloseTo(uncapped, 8)
  const original = staffRhythmicSpacing(previous.prepared, .8, 0).gaps
  expect(staffRhythmicSpacing(current.prepared, .8, 0).gaps).toEqual(original.map(gap => expect.closeTo(gap, 8)))
})

it('keeps row-start clearance fixed at 1.6S while only real inner/bar intervals stretch and score', () => {
  const m = model('1# 2 3 4 |', true)
  const xs = staffSpacingPositions(m.prepared, .8, 0), stretched = staffSpacingPositions(m.prepared, .8, 100)
  expect(stretched[0]).toBe(xs[0])
  expect(staffRhythmicSpacing(m.prepared, .8, 0).gaps).toHaveLength(xs.length)
  const right = Math.max(...m.prepared.signatures.flatMap(s => s.symbols.map(v => v.x + staffGlyphMetrics(v.glyph, v.size).right)))
  expect((m.start + xs[0]! - m.metrics.columns[0]!.left - right) * STAFF_SCALE).toBeCloseTo(1.6 * scoreLayoutConfig.staff.space, 8)
})

it('does not create samples for invisible exterior edges', () => {
  const m = model('1 2 3 4 |', true)
  const prepared = { ...m.prepared, metrics: { ...m.metrics, closing: false } }
  const data = staffRhythmicSpacing(prepared, .8, 0)
  expect(data.gaps).toHaveLength(3)
  expect(data.weight).toBeCloseTo(3)
})

it('preserves 75:25 note-pair direction without an extra beam discount', () => {
  const m = model('(1 2) 3 4 |')
  const head = staffGlyphMetrics('noteheadBlack'), unit = staffMusicSize() / 4 * scoreLayoutConfig.staff.spacingIncrementSpaces
  const weight = (m.metrics.columns[1]!.naturalAdvance - head.right + head.left) / unit
  expect(weight).toBeCloseTo(.5 ** .75, 8)
  expect(scoreLayoutConfig.staff.groupSpacingRatio).toBe(1)
  expect(scoreLayoutConfig.numbered.groupSpacingRatio).toBe(.75)
})

it('reuses one immutable interval chain without retaining width-specific positions or gaps', () => {
  for (const music of ['1# (2 3) 4 |', '([123:2]) 4^ |', '1^ 2^ :|', '1 2 3 4 ||'])
    for (const first of [false, true]) for (const tier of scoreLayoutConfig.staff.noteGapCandidates) {
      const shared = model(music, first, tier)
      for (const extra of [0, 31.125, 199.25, 12.5, 0, 400]) {
        const fresh = model(music, first, tier)
        expect(staffSpacingPositions(shared.prepared, tier, extra)).toEqual(staffSpacingPositions(fresh.prepared, tier, extra))
        expect(staffRhythmicSpacing(shared.prepared, tier, extra)).toEqual(staffRhythmicSpacing(fresh.prepared, tier, extra))
      }
    }
})

it('uses the last shared time span in a grand staff, rather than an earlier long note', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: 1^^ |\nB: (1d 2d 3d 4d 5d 6d 7d 1) |').score)
  const m = createStaffMeasure(doc.measures[0]!, true, true, measure, .8)
  const xs = staffSpacingPositions(m.prepared, .8, 0)
  const data = staffRhythmicSpacing(m.prepared, .8, 0)
  const last = m.minimum - m.start - m.endInset - xs.at(-1)! - m.metrics.columns.at(-1)!.after
  expect(last * STAFF_SCALE).toBeCloseTo(6, 8)
  expect(data.gaps.at(-1)).toBeCloseTo(6 / Math.sqrt(.5), 8) // final eighth, shared by both staves
})

it('counts shared staff columns across measures, excluding barlines and parallel voices', () => {
  const source = '{4/4}\nN: 1 2 3 4 | 5 6 7 1 |\nB: 1 2 3 4 | 5 6 7 1 |'
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const graph = prepareStaffLineGraph(doc, 240, false, measure, .8, undefined, undefined, { pageWidth: 1600 })
  expect(graph.makeLines([2])[0]!.visualDensityCost).toBe((7 / 32) ** 4)
  expect(graph.makeLines([1, 2]).map(line => line.visualDensityCost)).toEqual([0, 0])
})

it('excludes the inline section inset from the distance between first and second measures', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: 1 2 3 4 | 5 6 7 1 |').score)
  const graph = prepareStaffLineGraph(doc, 240, false, measure, .8, undefined, undefined, { pageWidth: 1200 })
  const heading = graph.measured[0]!
  // At a fixed music width translating the system must leave anchor distances unchanged.
  const original = graph.makeLines([2])[0]!
  const shifted = prepareStaffLineGraph(doc, 240 + 30 * STAFF_SCALE, false, measure, .8, undefined, undefined, { pageWidth: 1200 })
  shifted.measured[0]!.head = heading.head + 30
  shifted.measured[0]!.inset = heading.inset + 30
  expect(shifted.makeLines([2])[0]!.visualDensityCost).toBeCloseTo(original.visualDensityCost!, 12)
})

it('separates short-note comfort from hard spacing and stretch in both reader versions', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: ((3 4 5 6)) (3 4) 5 6 |||').score)
  const prepare = (linear: boolean) => createStaffMeasure(doc.measures[0]!, true, false, measure, .8, 0,
    createStaffPreparation(doc, 0, linear))
  const current = prepare(false), previous = prepare(true)
  expect(current.minimum).toBe(previous.minimum)
  for (const extra of [0, 25, 120]) {
    const a = staffRhythmicSpacing(current.prepared, .8, extra)
    const b = staffRhythmicSpacing(previous.prepared, .8, extra)
    expect(a.anchors).toEqual(b.anchors)
    expect(a.gaps[0]).toBeCloseTo(b.gaps[0]! / 2, 8)
    expect(a.gaps[3]).toBeCloseTo(b.gaps[3]! * Math.sqrt(.25 ** .75 * .5 ** .25), 8)
    expect(a.gaps[4]).toBeCloseTo(b.gaps[4]! * Math.sqrt(.5), 8)
    expect(a.gaps[6]).toBeCloseTo(b.gaps[6]!, 8)
  }
})
