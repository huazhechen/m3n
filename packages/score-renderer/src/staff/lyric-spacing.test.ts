// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { lyricSpacing } from '@m3n/numbered-notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasure, drawStaffMeasure, STAFF_SCALE } from './staff-engine.js'
import { createStaffMeasureMinimum } from './line-layout.js'
import { createStaffPreparation } from './staff-engine.js'
import { SvgGeometry, findAll, hasClass, overlapsX, type MeasureText } from './layout-svg.js'
import { planStaffLines } from './line-layout.js'
import { engraveStaffSystems } from './staff-system.js'

const measureText: MeasureText = (text, size) => ({ width: text.length * size, left: 0, right: text.length * size, ascent: size * 0.8, descent: size * 0.2 })
const source = '{2/4}\nN: ||: (1 2 3 4) :|||\nL1: Spring summer autumn winter\nL2: Morning evening sunshine moonlight'

it.each([[0.8, 0], [1.6, 0], [2.4, 0]])('reserves a pair gap for music spacing %s without adding music clearance', (spacing, gap) => {
  const document = projectStaffDocument(analyzeM3N(source).score)
  const measure = document.measures[0]!
  const model = createStaffMeasure(measure, false, false, measureText, spacing)
  const minimum = createStaffMeasureMinimum(false, measureText, createStaffPreparation())
  expect(minimum(measure, false, spacing)).toBe(model.minimum)
  drawStaffMeasure(model, model.minimum, 0)
  const notes = model.entries[0]!.map(entry => entry.notes[0]!)
  const words = ['Morning', 'evening', 'sunshine', 'moonlight']
  for (let i = 1; i < notes.length; i++) {
    const center = (index: number) => (notes[index]!.headLeft + notes[index]!.headRight) / 2
    const left = center(i) - measureText(words[i]!, lyricSpacing.fontSize / STAFF_SCALE).width / 2
    const right = center(i - 1) + measureText(words[i - 1]!, lyricSpacing.fontSize / STAFF_SCALE).width / 2
    expect((left - right) * STAFF_SCALE).toBeCloseTo(gap)
  }
})

it('keeps 3px between music and lyrics and 3px between lyric rows', () => {
  const document = projectStaffDocument(analyzeM3N(source).score)
  const lines = planStaffLines(document, 720, false, measureText, 0.25)
  const system = engraveStaffSystems(document, lines, 720, measureText, 0.25, false)[0]!
  const geometry = new SvgGeometry(system.node, measureText)
  const verses = findAll(system.node, node => hasClass(node, 'verse'))
  const first = verses.filter(node => node.attributes.id?.endsWith('-v1'))
  const second = verses.filter(node => node.attributes.id?.endsWith('-v2'))
  const firstBottom = Math.max(...first.map(node => geometry.ink(node).bottom))
  const secondTop = Math.min(...second.map(node => geometry.ink(node).top))
  const music = findAll(system.node, node => hasClass(node, 'staff')).flatMap(staff => geometry.withoutClasses(staff, ['verse']))
  const lyricPieces = first.flatMap(verse => geometry.pieces(verse))
  const clearances = lyricPieces.flatMap(lyric => music.filter(piece => overlapsX(piece, lyric)).map(piece => (lyric.top - piece.bottom) * STAFF_SCALE))
  expect(Math.min(...clearances)).toBeCloseTo(3)
  expect((secondTop - firstBottom) * STAFF_SCALE).toBeCloseTo(3)
})

it.each([0, 2, 4])('preserves a %spx lyric floor with canonical tight music spacing', gap => {
  const document = projectStaffDocument(analyzeM3N(source).score)
  const preparation = createStaffPreparation(document, gap)
  const measure = document.measures[0]!
  const model = createStaffMeasure(measure, false, false, measureText, .8, undefined, preparation)
  const minimum = createStaffMeasureMinimum(false, measureText, preparation)
  expect(minimum(measure, false, .8)).toBe(model.minimum)
  drawStaffMeasure(model, model.minimum, 0)
  const notes = model.entries[0]!.map(entry => entry.notes[0]!)
  const words = ['Morning', 'evening', 'sunshine', 'moonlight']
  for (let i = 1; i < notes.length; i++) {
    const center = (index: number) => (notes[index]!.headLeft + notes[index]!.headRight) / 2
    const left = center(i) - measureText(words[i]!, lyricSpacing.fontSize / STAFF_SCALE).width / 2
    const right = center(i - 1) + measureText(words[i - 1]!, lyricSpacing.fontSize / STAFF_SCALE).width / 2
    expect((left - right) * STAFF_SCALE).toBeCloseTo(gap)
  }
})

it.each([0, 2, 4])('keeps the %spx lyric floor across adjacent measure workspaces', gap => {
  const score = analyzeM3N('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: Morning evening sunshine moonlight morning evening sunshine moonlight').score
  const document = projectStaffDocument(score), preparation = createStaffPreparation(document, gap)
  const models = document.measures.map((m, i) => createStaffMeasure(m, i === 0, false, measureText, .8, undefined, preparation))
  let offset = 0
  const lyricBoxes: Array<{ left: number; right: number }> = []
  for (const model of models) {
    drawStaffMeasure(model, model.minimum, offset)
    for (const entry of model.entries[0]!) {
      const note = entry.notes[0]!, center = (note.headLeft + note.headRight) / 2
      const width = measureText(entry.item.lyrics[0]!.text, lyricSpacing.fontSize / STAFF_SCALE).width
      lyricBoxes.push({ left: center - width / 2, right: center + width / 2 })
    }
    offset += model.minimum
  }
  for (let i = 1; i < lyricBoxes.length; i++)
    expect((lyricBoxes[i]!.left - lyricBoxes[i - 1]!.right) * STAFF_SCALE).toBeGreaterThanOrEqual(gap - 1e-7)
})

it('includes lyric underline stroke caps in the zero-gap minimum clearance', () => {
  const document = projectStaffDocument(analyzeM3N('{2/4}\nN: (1 2 3 4) |||\nL: (Spring) (summer) (autumn) (winter)').score)
  const model = createStaffMeasure(document.measures[0]!, false, false, measureText, 0.25)
  expect(model.entries[0]!.every(entry => entry.item.lyrics[0]?.underlined)).toBe(true)
  drawStaffMeasure(model, model.minimum, 0)
  const centers = model.entries[0]!.map(entry => (entry.notes[0]!.headLeft + entry.notes[0]!.headRight) / 2)
  const widths = ['Spring', 'summer', 'autumn', 'winter'].map(word => measureText(word, lyricSpacing.fontSize / STAFF_SCALE).width)
  for (let i = 1; i < centers.length; i++)
    expect((centers[i]! - centers[i - 1]! - (widths[i]! + widths[i - 1]!) / 2) * STAFF_SCALE - 1).toBeCloseTo(0)
})
