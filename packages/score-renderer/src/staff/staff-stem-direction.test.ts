import { expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation } from './staff-engine.js'
import { createStaffMeasureMinimum, planStaffLines } from './line-layout.js'
import { engraveStaffSystems, prepareStaffSystems } from './staff-system.js'
import { textMeasurer, SvgGeometry, xml } from './layout-svg.js'
import * as systemLayout from './system-layout.js'

function prepare(source: string) {
  const document = projectStaffDocument(analyzeM3N(source).score), measure = textMeasurer()
  const preparation = createStaffPreparation(document)
  const prepared = preparation.measure(document.measures[0]!, true, document.hasBass, measure)
  return { document, measure, preparation, prepared }
}
function beamDirections(source: string) {
  const { prepared } = prepare(source)
  return prepared.beams.map(beam => beam.indices.map(index => prepared.entries[beam.lane]!.flatMap(entry => entry.notes)[index]!.direction))
}
it.each([
  ['1ee ((3 2e 2e 2e))', -1],
  ['1d ((5 2e 5 5))', 1],
])('keeps the pitch-based beam direction instead of borrowing surrounding row space: %s', (music, direction) => {
  const source = `{2/4}\nN: ${music} |`
  expect(beamDirections(source)).toEqual([Array(4).fill(direction)])
  const { document, measure, preparation } = prepare(source)
  for (const width of [528, 640, 720]) {
    const lines = planStaffLines(document, width, false, measure, .8, createStaffMeasureMinimum(false, measure, preparation))
    const arrange = vi.spyOn(systemLayout, 'arrangeStaffSystem')
    try {
      const rows = engraveStaffSystems(document, lines, width, measure, .8, false, 1, preparation, undefined, undefined, true, false)
      expect(arrange).toHaveBeenCalledTimes(lines.length)
      expect(rows.every(row => !('data-m3n-beam-flips' in row.node.attributes))).toBe(true)
    } finally { arrange.mockRestore() }
  }
})

it('prefers upward stems near the middle only when that lane has visible lyrics', () => {
  const source = '{3/4}\nN: 7 ((7 1e 7 1e)) 1e |'
  expect(beamDirections(source)).toEqual([Array(4).fill(-1)])
  const { prepared } = prepare(source + '\nL: 啊 啊 啊 啊 啊 啊')
  expect(prepared.entries[0]!.flatMap(entry => entry.notes).every(note => note.direction === 1)).toBe(true)
  const hidden = prepare(source + '\nL: \u200B \u200B \u2800').prepared
  expect(hidden.entries[0]![0]!.notes[0]!.direction).toBe(-1)
})

it('keeps clearly high and low groups conventional even beside lyrics', () => {
  const source = '{2/4}\nN: ((2e 3e 2e 3e)) ((1 2 1 2)) |'
  const expected = [Array(4).fill(-1), Array(4).fill(1)]
  expect(beamDirections(source)).toEqual(expected)
  expect(beamDirections(source + '\nL: 啊 啊 啊 啊 啊 啊 啊 啊')).toEqual(expected)
})

it('does not transfer the melody lyric preference to the bass lane', () => {
  const source = '{2/4}\nN: ((7 1e 7 1e)) 1 |\nB: ((2d 3d 2d 3d)) 1d |'
  const before = prepare(source).prepared, after = prepare(source + '\nL: 啊 啊 啊 啊 啊').prepared
  expect(after.entries[0]!.flatMap(entry => entry.notes).slice(0, 4).map(note => note.direction)).toEqual(Array(4).fill(1))
  expect(after.entries[1]!.flatMap(entry => entry.notes).map(note => note.direction))
    .toEqual(before.entries[1]!.flatMap(entry => entry.notes).map(note => note.direction))
})

it.each([
  '{2/4}\nN: 1ee ((3 2e 2e 2e)) | 1d ((5 2e 5 5)) |',
  '{3/4}\nN: 1ee ((7 1e 7 1e)) 1d |\nL: 啊 啊 啊 啊 啊 啊',
  '{4/4}\nN: ((6# 7 6# 7)) ([123:2]) 4{ac(5 6)} 5 |\nL: 啊 啊 啊 啊 啊 啊 啊 啊',
])('keeps staged, numeric, deferred and painted geometry identical with fixed directions: %s', source => {
  const { document, measure, preparation } = prepare(source)
  const lines = planStaffLines(document, 640, false, measure, .8, createStaffMeasureMinimum(false, measure, preparation))
  const draw = (numeric: boolean, deferred = false) => engraveStaffSystems(document, lines, 640, measure, .8, false, 1, preparation, undefined, undefined, numeric, deferred)
  const painted = draw(false), numeric = draw(true), deferred = draw(true, true)
  const staged = prepareStaffSystems(document, lines, 640, measure, .8, false, 1, preparation)
  for (let index = 0; index < lines.length; index++) {
    const actual = numeric[index]!, pending = deferred[index]!, expected = painted[index]!
    const before = { ...pending.ink }
    expect(pending.pieces).toEqual([])
    pending.materializeInk?.()
    expect(pending.ink).toEqual(before)
    expect(pending.pieces).toEqual(actual.pieces)
    expect(pending.spacingPieces).toEqual(actual.spacingPieces)
    expect(staged[index]!.complete().pieces).toEqual(actual.pieces)
    expect(new SvgGeometry(actual.node, measure).ink(actual.node)).toEqual(new SvgGeometry(expected.node, measure).ink(expected.node))
    expect(xml(actual.node)).toEqual(xml(expected.node))
  }
})
