import { prepareStaffLineGraph } from './line-layout.js'
import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasure, staffSpacingWeight, staffRhythmicSpacing, staffSpacingPositions, drawStaffMeasure, STAFF_SCALE } from './staff-engine.js'
import { staffRhythmicClearance } from './staff-spacing.js'
import { xml } from './layout-svg.js'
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
  for (const spacing of [.8, 1.2, 2.4]) {
    const m = model(music, false, spacing)
    const xs = staffSpacingPositions(m.prepared, spacing, 0)
    const stretched = staffSpacingPositions(m.prepared, spacing, 80)
    const space = scoreLayoutConfig.staff.space
    const first = xs[0]! - m.metrics.columns[0]!.left
    const last = m.minimum - m.start - m.endInset - xs.at(-1)! - m.metrics.columns.at(-1)!.after
    const final = m.minimum + 80 - m.start - m.endInset - stretched.at(-1)! - m.metrics.columns.at(-1)!.after
    expect(first * STAFF_SCALE).toBeCloseTo(12, 8)
    expect(stretched[0]).toBeCloseTo(xs[0]!, 8)
    expect(last * STAFF_SCALE).toBeCloseTo(Math.max(6, space * spacing * weight), 8)
    const data = staffRhythmicSpacing(m.prepared, spacing, 0)
    expect(data.gaps).toHaveLength(xs.length)
    const tail = m.metrics.columns.at(-1)!
    const comfortLast = last + tail.after - (tail.comfortAfter ?? tail.after)
    expect(data.gaps.at(-1)).toBeCloseTo(comfortLast * STAFF_SCALE / (weight < 1 ? Math.sqrt(weight) : weight), 8)
    const expanded = staffRhythmicSpacing(m.prepared, spacing, 80)
    expect(expanded.gap - data.gap).toBeCloseTo(80 * STAFF_SCALE, 8)
    expect(final).toBeGreaterThan(last)
    expect(expanded.gaps.at(-1)).toBeCloseTo((final + tail.after - (tail.comfortAfter ?? tail.after)) * STAFF_SCALE / tail.comfortWeight!, 8)
  }
})

it.each([
  ['3^^ |', 2],
  ['3^ 4^ |', Math.SQRT2],
  ['3^ 4 5 |', Math.SQRT2 ** .75],
] as const)('dampens duration differences for surplus without changing comfort for %s', (music, firstWeight) => {
  const current = model(music, true)
  const weights = current.metrics.columns.map(column => column.comfortWeight!)
  expect(weights[0]).toBeCloseTo(firstWeight, 8)
  expect(staffSpacingWeight(current.prepared)).toBeCloseTo(weights.reduce((sum, w) => sum + w ** .75, 0), 8)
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

it.each([
  '((3 4 5 6)) 3 4 5 |',
  '((3 4) 5) 3 4 5 |',
  '(3 4 5 6) 3 4 |',
])('equalizes pressure across rapid runs while preserving the hard gap for %s', music => {
  const m = model(music, true)
  const positions = (extra: number) => staffSpacingPositions(m.prepared, .8, extra)
  const minimum = positions(0), expanded = positions(80)
  const gap = minimum[1]! - minimum[0]!
  const [left, right] = m.metrics.columns
  const hard = (gap - left!.after - right!.left) * STAFF_SCALE
  expect(hard).toBeCloseTo(6 * left!.duration!, 8)
  expect(expanded[1]! - expanded[0]!).toBeGreaterThan(gap)
  // Once every spring is active, clearance divided by stretch weight is constant.
  const rhythm = staffRhythmicSpacing(m.prepared, .8, 2000)
  const forces = rhythm.gaps.map((value, i) => value * m.metrics.columns[i]!.comfortWeight! ** .25)
  for (const force of forces) expect(force).toBeCloseTo(forces[0]!, 8)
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
  for (const music of ['1# (2 3) 4 |', '([123:2]) 4^ |', '1^ 2^ :|', '1 2 3 4 ||', '(3d 4d# 5d 6d) 3 4 |'])
    for (const first of [false, true]) for (const spacing of [.8, 1.2, 2.4]) {
      const shared = model(music, first, spacing)
      for (const extra of [0, 31.125, 199.25, 12.5, 0, 400]) {
        const fresh = model(music, first, spacing)
        expect(staffSpacingPositions(shared.prepared, spacing, extra)).toEqual(staffSpacingPositions(fresh.prepared, spacing, extra))
        const gap = staffRhythmicClearance(shared.prepared, spacing, extra)
        const rhythm = staffRhythmicSpacing(shared.prepared, spacing, extra)
        expect(gap).toBe(rhythm.gap)
        expect(rhythm).toEqual(staffRhythmicSpacing(fresh.prepared, spacing, extra))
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
  const tail = m.metrics.columns.at(-1)!
  expect(data.gaps.at(-1)).toBeCloseTo((6 + (tail.after - tail.comfortAfter!) * STAFF_SCALE) / Math.sqrt(.5), 8) // final eighth, shared by both staves
})

it('counts shared staff columns across measures, excluding barlines and parallel voices', () => {
  const source = '{4/4}\nN: 1 2 3 4 | 5 6 7 1 |\nB: 1 2 3 4 | 5 6 7 1 |'
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const graph = prepareStaffLineGraph(doc, 240, false, measure, .8, undefined, undefined, { pageWidth: 1600 })
  const cost = graph.makeLines([2])[0]!.visualDensityCost!
  expect(cost).toBeGreaterThan(0)
  // Exactly one eight-column window. Doubling the page width halves its normalized advance.
  const wider = prepareStaffLineGraph(doc, 240, false, measure, .8, undefined, undefined, { pageWidth: 3200 })
  const advance = 17 - Math.sqrt(cost * 16)
  expect(wider.makeLines([2])[0]!.visualDensityCost).toBeCloseTo((17 - advance / 2) ** 2 / 16, 8)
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

it('normalizes short-note comfort by the square root of the rhythmic weight', () => {
  const current = model('((3 4 5 6)) (3 4) 5 6 |||', true)
  const weights = [.25, .25, .25, .25 ** .75 * .5 ** .25, .5, .5 ** .75, 1, 1]
  const columns = current.metrics.columns
  columns.forEach((column, i) => expect(column.comfortWeight).toBeCloseTo(Math.sqrt(weights[i]!), 8))
  for (const extra of [0, 25, 120]) {
    const { anchors, gaps } = staffRhythmicSpacing(current.prepared, .8, extra)
    for (let i = 0; i + 1 < anchors.length; i++) {
      const clearance = anchors[i + 1]! - anchors[i]! - columns[i]!.comfortAfter! - columns[i + 1]!.comfortLeft!
      expect(gaps[i]).toBeCloseTo(clearance * STAFF_SCALE / Math.sqrt(weights[i]!), 8)
    }
  }
})

it.each([
  '{4/4}\nN: 1d 2d 3d 4d |',
  '{4/4}\nN: 1ee 2ee 3ee 4ee |',
  '{4/4}\nN: 1ee# 2ee 3ee 4ee |',
  '{4/4}\nN: [1ee3ee5ee:h] 2ee 3ee 4ee |',
  '{4/4}\nN: 1ee 2ee 3ee 4ee |\nL: 春 天 花 开',
  '{4/4}\nN: 1ee 2ee 3ee 4ee |\nB: 1dd 2dd 3dd 4dd |',
])('excludes ledger protrusions from comfort while preserving safe geometry: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const hasBass = source.includes('B:')
  for (const spacing of [.8, 1.2, 2.4]) {
    const current = createStaffMeasure(doc.measures[0]!, true, hasBass, measure, spacing, 120)
    const columns = current.metrics.columns
    expect(columns.some(c => c.comfortLeft! < c.left || c.comfortAfter! < c.after)).toBe(true)
    const notes = current.prepared.entries.flatMap(lane => lane.flatMap(entry => entry.notes))
    columns.forEach(c => {
      expect(c.comfortLeft).toBeLessThanOrEqual(c.left)
      expect(c.comfortAfter).toBeLessThanOrEqual(c.after)
    })
    // Every non-ledger note attachment still contributes its full ink bounds.
    for (const note of notes) {
      expect(columns.some(c => c.comfortLeft! >= note.left && c.comfortAfter! >= note.after)).toBe(true)
    }
    for (const extra of [0, 31.125, 160]) {
      const { anchors, gaps } = staffRhythmicSpacing(current.prepared, spacing, extra)
      for (let i = 0; i < gaps.length; i++) {
        const left = columns[i]!, right = columns[i + 1]
        const end = anchors[i + 1] ?? current.minimum + extra - current.endInset
        const clearance = end - anchors[i]! - left.comfortAfter! - (right?.comfortLeft ?? 0)
        expect(gaps[i]).toBeCloseTo(clearance * STAFF_SCALE, 8)
      }
      expect(xml(drawStaffMeasure(current, current.minimum + extra, 0))).toContain('ledger-line')
    }
  }
})

it('leaves non-ledger comfort unchanged, including accidentals and flags', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: (3# 4 5 6) 3 4 |').score)
  const m = createStaffMeasure(doc.measures[0]!, true, false, measure, .8)
  expect(m.metrics.columns.every(c => c.comfortLeft === c.left && c.comfortAfter === c.after)).toBe(true)
})

it('measures both sides of accidentals once per pair, excluding ledger lines', () => {
  const current = model('1 2# 4# 5 |')
  const { anchors, accidentalGaps } = staffRhythmicSpacing(current.prepared, .8, 25)
  expect(accidentalGaps).toHaveLength(3)
  const columns = current.metrics.columns
  accidentalGaps.forEach((gap, i) => {
    const clearance = anchors[i + 1]! - anchors[i]! - columns[i]!.comfortAfter! - columns[i + 1]!.comfortLeft!
    expect(gap).toBeCloseTo(clearance * STAFF_SCALE, 8)
  })
  expect(staffRhythmicSpacing(model('1ee 2ee 3ee 4ee |').prepared, .8, 25).accidentalGaps).toEqual([])
})
