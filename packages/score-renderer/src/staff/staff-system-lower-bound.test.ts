import { analyzeM3N } from '@m3n/notation'
import { scoreCorePageLowerBound } from '@m3n/numbered-notation/layout'
import { expect, it, vi } from 'vitest'
import { xml, type MeasureText } from './layout-svg.js'
import { createStaffMeasureMinimum, planStaffLines } from './line-layout.js'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation } from './staff-engine.js'
import { paginateStaffBlocks, staffRowBlock } from './staff-row-pagination.js'
import { engraveStaffSystems } from './staff-system.js'
import { staffLyricPageBound } from './staff-lyric-page-bound.js'

const measure: MeasureText = (text, size) => ({ width: text.length * size / 2, left: 0, right: text.length * size / 2, ascent: size * .8, descent: size * .2 })

it('shares cross-row relation lookup across completed rows', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: {lg}1 2 3 4 |{br} 5 6 7 1e{/} |||').score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 360, false, measure, .8, minimum)
  const location = new Map<string, number>()
  lines.forEach((line, row) => line.measures.forEach(member => member.measure.melody.forEach(event => location.set(event.id, row))))
  const lookup = vi.fn((id: string) => location.get(id))
  const rows = engraveStaffSystems(doc, lines, 360, measure, .8, false, 1, preparation, undefined, lookup, true, false)
  expect(lookup).toHaveBeenCalledTimes(2)
  const expected = engraveStaffSystems(doc, lines, 360, measure, .8, false, 1, createStaffPreparation(doc), undefined, undefined, true, false)
  expect(rows.map(row => xml(row.node))).toEqual(expected.map(row => xml(row.node)))
})

it.each([[false, false], [false, true], [true, false], [true, true]])('bounds invariant music and lyrics without engraving attachments (equal=%s, lyrics=%s)', (equal, lyrics) => {
  const source = '{4/4}\nN: ' + '1d/ 3/ ((5 6 7)) 1e 2ee | 0 2 3 4 | '.repeat(8)
    + (lyrics ? '\nL1: ' + '(春夏) 天 地 风 云 星 月 山 川 花 开 '.repeat(8)
      + '\nL2: ' + 'Blue twin-kle bright sun % _ morn-ing light sky '.repeat(8) : '')
  const document = projectStaffDocument(analyzeM3N(source).score)
  document.score.equalMeasures = equal
  const preparation = createStaffPreparation(document), minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [528, 618, 720]) for (const spacing of [.8, 1.6, 2.4]) {
    const lines = planStaffLines(document, width, equal, measure, spacing, minimum)
    const bounds = lines.map(line => staffLyricPageBound(line, measure, spacing, equal, preparation)!)
    const systems = engraveStaffSystems(document, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    bounds.forEach((bound, index) => {
      const actual = systems[index]!, lower = bound.lowerBoundGeometry!
      expect(lower.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
      expect(lower.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
      expect(bound.core).toEqual(actual.core)
      for (const [pieces, field] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const)
        for (const piece of pieces) expect(actual.spacingPieces.some(ink => ink.left <= piece.left + 1e-8 && ink.right >= piece.right - 1e-8
          && (field === 'top' ? ink.top <= piece.top + 1e-8 : ink.bottom >= piece.bottom - 1e-8))).toBe(true)
    })
    for (const pageHeight of [300, 500, 800]) {
      const options = { pageHeight, margin: 10, gap: 15, headerGap: 12, directional: true }
      const exact = paginateStaffBlocks(systems.map((system, index) => staffRowBlock(system, index, 15)), pageHeight, 15, true)
      expect(scoreCorePageLowerBound(bounds, options)).toBeLessThanOrEqual(exact.heights.length)
    }
  }
})

it('keeps directional constraints within exact row ink across widths and spacing', () => {
  const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(8) + '\nL: ' + '春 天 花 开 '.repeat(8)
  const doc = projectStaffDocument(analyzeM3N(source).score)
  expect(doc.hasBass).toBe(false)
  const preparation = createStaffPreparation(doc)
  const minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [528, 618, 720]) for (const spacing of [.6, 1.2, 1.8]) {
    const lines = planStaffLines(doc, width, false, measure, spacing, minimum)
    const bounds = lines.map(line => staffLyricPageBound(line, measure, spacing, false, preparation)!)
    const systems = engraveStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    bounds.forEach((block, row) => {
      const exact = systems[row]!, lower = block.lowerBoundGeometry!
      expect(block.height, `height row ${row}`).toBeLessThanOrEqual(exact.ink.bottom - exact.ink.top + 1e-10)
      expect(lower.top, `top row ${row}`).toBeGreaterThanOrEqual(exact.ink.top - 1e-8)
      expect(lower.bottom, `bottom row ${row}`).toBeLessThanOrEqual(exact.ink.bottom + 1e-8)
      for (const [channel, field, compare] of [
        [lower.topInk, 'top', (actual: number, bound: number) => actual <= bound + 1e-8],
        [lower.bottomInk, 'bottom', (actual: number, bound: number) => actual >= bound - 1e-8],
      ] as const) for (const piece of channel) {
        expect(exact.spacingPieces.some(actual => actual.left <= piece.left + 1e-8 && actual.right >= piece.right - 1e-8
          && compare(actual[field], piece[field])), `${field} row ${row}: ${JSON.stringify(piece)}`).toBe(true)
      }
    })
  }
})

it.each([
  '{key=F}{3/4}\nN: {lg}([3 4 3:2]){/} 6. (3) | 1 2 3 | 4 5 6 |',
  '{4/4}\nN: 1 2 3 4 | 5 6 7 1\' | 1 2 3 4 | 5 6 7 1\' |',
  '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e | 2e 3e 4e 5e{/} |||\nL: 春夏秋冬山川天地春夏秋冬',
])('pre-avoidance bounds never require more pages than complete rows: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [180, 300, 600]) for (const spacing of [.6, 1.2, 1.8]) {
    const lines = planStaffLines(doc, width, false, measure, spacing, minimum)
    const lower = lines.map(line => staffLyricPageBound(line, measure, spacing, false, preparation)!)
    const systems = engraveStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    const actual = systems.map((row, index) => staffRowBlock(row, index, 24))
    for (const height of [250, 400, 800]) {
      const pages = paginateStaffBlocks(actual, height, 24, true, 24).heights.length
      expect(scoreCorePageLowerBound(lower, { pageHeight: height, margin: 10, gap: 24, headerGap: 16, directional: true })).toBeLessThanOrEqual(pages)
    }
  }
})

it.each([
  '{2/4}\nN: 1ee ((3 2e 2e 2e)) |',
  '{2/4}\nN: 1d ((5 2e 5 5)) |',
  '{3/4}\nN: 1ee ((7 1e 7 1e)) 1d |\nL: 啊 啊 啊 啊 啊 啊',
])('invariant bounds preserve fixed beam directions: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 640, false, measure, .8, minimum)
  const bounds = lines.map(line => staffLyricPageBound(line, measure, .8, false, preparation)!)
  const exact = engraveStaffSystems(doc, lines, 640, measure, .8, false, 1, preparation, undefined, undefined, true, false)
  bounds.forEach((row, index) => {
    const actual = exact[index]!, lower = row.lowerBoundGeometry!
    expect(lower.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
    expect(lower.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
    for (const [pieces, field] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const)
      for (const piece of pieces) expect(actual.spacingPieces.some(ink => ink.left <= piece.left + 1e-8 && ink.right >= piece.right - 1e-8
        && (field === 'top' ? ink.top <= piece.top + 1e-8 : ink.bottom >= piece.bottom - 1e-8))).toBe(true)
  })
})

it.each([
  '{4/4}\nN: {lg}1d ([2# 3e 4:2]) 5 6 | {br}7 1e 2e 3e{/} |||\nL: 春 天 花 开 山 川 天 地 风 云',
  '{4/4}\n===练习{br}\nN: {text="慢"}1{tip} 2{hold} {lg}3 4 | {br}5 6{/} {cresc}7 1e{/} |||',
])('keeps completed output stable after another width uses the placement workspace: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score), preparation = createStaffPreparation(doc)
  const minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 360, false, measure, .8, minimum)
  const actual = engraveStaffSystems(doc, lines, 360, measure, .8, true, 1, preparation, undefined, undefined, true, false)
  const markup = actual.map(row => xml(row.node)), pieces = structuredClone(actual.map(row => row.pieces))
  const otherLines = planStaffLines(doc, 620, false, measure, 1.6, minimum)
  engraveStaffSystems(doc, otherLines, 620, measure, 1.6, false, 1, preparation, undefined, undefined, true, false)
  const expected = engraveStaffSystems(doc, lines, 360, measure, .8, true, 1, createStaffPreparation(doc), undefined, undefined, true, false)
  expect(actual.map(row => xml(row.node))).toEqual(markup)
  expect(actual.map(row => row.pieces)).toEqual(pieces)
  expect(markup).toEqual(expected.map(row => xml(row.node)))
})
