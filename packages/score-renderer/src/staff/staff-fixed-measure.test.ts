// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { createStaffMeasureMinimum, planStaffLines, prepareStaffLineGraph, STAFF_SCALE, type StaffMeasureMinimum } from './line-layout.js'
import { planScoreLinesGlobally, scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { projectStaffDocument, splitStaffMeasure } from './staff-document.js'
import { textMeasurer, xml } from './layout-svg.js'
import { createStaffPreparation, createStaffMeasure, drawStaffMeasure, staffReadingSpacing } from './staff-engine.js'

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

describe('fixed staff measure preparation', () => {
  it.each([false, true])('keeps selected row geometry exact without a redundant candidate table (equal=%s)', equal => {
    const source = '{key=F}{4/4}\nN: ' + '([1 2# 3:2]) 4 5 6 | 1^ 2^ | '.repeat(5) + '{br} 3 4 5 6 |||\nL: ' + '春 天 花 开 山 川 '.repeat(10)
    const document = projectStaffDocument(analyzeM3N(source).score), measure = textMeasurer()
    const minimum = createStaffMeasureMinimum(false, measure, createStaffPreparation(document))
    for (const width of [180, 360, 600]) {
      const full = prepareStaffLineGraph(document, width, equal, measure, .25, minimum)
      const rows = prepareStaffLineGraph(document, width, equal, measure, .25, minimum,
        full.measured.map(member => member.measure), { rowsOnly: true })
      const ends = planScoreLinesGlobally(full.candidates)
      expect(rows.candidates).toEqual([])
      expect(rows.measured).toEqual(full.measured)
      expect(rows.makeLines(ends)).toEqual(full.makeLines(ends))
    }
  })
  it('isolates prepared descriptor variants at the exact inline-heading threshold', () => {
    const document = projectStaffDocument(analyzeM3N('{4/4}\nN: 1^ 2^ |||').score)
    const event = document.measures[0]!.melody[0]!.event
    event.sectionLabel = 'Synthetic heading'; event.sectionLabelBreakAfter = false
    const measure = textMeasurer(), minimum = createStaffMeasureMinimum(false, measure, createStaffPreparation(document))
    const threshold = minimum.describe!(document.measures[0]!).labelWidth * 2
    const graph = (width: number, candidatesOnly = false, spacing = .25) => prepareStaffLineGraph(document, width, false, measure, spacing, minimum, document.measures, { candidatesOnly })
    const wide = graph(threshold + 1).measured[0]!, narrow = graph(threshold - 1).measured[0]!
    const style = scoreLayoutConfig.staff
    expect(wide.inset * STAFF_SCALE).toBeCloseTo(measure(event.sectionLabel, style.sectionLabel, true).width + style.sectionLabelInset)
    expect(narrow.inset).toBe(0)
    expect(graph(threshold).measured[0]).toBe(wide)
    expect(graph(threshold - 2).measured[0]).toBe(narrow)
    const coarse = graph(threshold, true).measured[0]!
    expect(coarse.stretch).toBeUndefined()
    expect(wide.stretch).toBeDefined()
    expect(coarse).not.toBe(wide)
    expect(graph(threshold, false, .375).measured[0]).not.toBe(wide)
    const fresh = prepareStaffLineGraph(document, threshold, false, measure, .25,
      createStaffMeasureMinimum(false, measure, createStaffPreparation(document)), document.measures).measured[0]!
    expect(fresh).toEqual(wide)
    expect(fresh).not.toBe(wide)
  })
  it('keeps custom musical minimum functions live across graph preparations', () => {
    const document = projectStaffDocument(analyzeM3N('{4/4}\nN: 1^ 2^ |||').score)
    let body = 50
    const minimum: StaffMeasureMinimum = (_measure, first) => body + (first ? 10 : 0)
    const graph = () => prepareStaffLineGraph(document, 600, false, textMeasurer(), .25, minimum)
    const first = graph()
    body = 90
    expect(first.measured[0]!.body).toBe(50)
    expect(graph().measured[0]!.body).toBe(90)
  })
  it.each([
    '{key=F}{4/4}\nN: ||: 1# (2 3) 4 5 :|||',
    '{4/4}\nN: [135:h]{arp}{ac(6# 7)} 2{tip} 3{prall} 4 |||\nB: 1d 2d 3d 4d |||',
    '{4/4}\nN: ([0 2# 3:2]) 4 5 6 |||\nL: 春夏秋冬 |',
    '{4/4}\nN: 1 2 {key=G} 3 4 |||',
  ])('matches full model reconstruction with explicit spacing values: %s', source => {
    const document = projectStaffDocument(analyzeM3N(source).score), measure = textMeasurer()
    const preparation = createStaffPreparation(), minimum = createStaffMeasureMinimum(document.hasBass, measure, preparation)
    for (const item of document.measures) for (const first of [true, false]) {
      for (const spacing of [0.375, 0.25, 0.34375, 0.28125, 0.3125, 0.25]) {
        const fresh = createStaffMeasure(item, first, document.hasBass, measure, spacing)
        expect(minimum(item, first, spacing)).toBe(fresh.minimum)
        const shared = createStaffMeasure(item, first, document.hasBass, measure, spacing, 160, preparation)
        const independent = createStaffMeasure(item, first, document.hasBass, measure, spacing, 160)
        expect(xml(drawStaffMeasure(shared, shared.minimum + 80, 20)))
          .toBe(xml(drawStaffMeasure(independent, independent.minimum + 80, 20)))
      }
    }
  })
  it('preserves lazy reading diagnostics after the drawing model is reused', () => {
    const item = projectStaffDocument(analyzeM3N('{4/4}\nN: 1 (2 3) 4 5 |||').score).measures[0]!
    const model = createStaffMeasure(item, true, false, textMeasurer(), .6)
    const expected = staffReadingSpacing(model.prepared, .6, 37).reading
    const node = drawStaffMeasure(model, model.minimum + 37, 17)
    drawStaffMeasure(model, model.minimum + 123, 50)
    expect(xml(node)).toContain(`data-m3n-reading-ratio="${expected.worstRatio}"`)
    expect(node.attributes['data-m3n-reading-ratio']).toBe(String(expected.worstRatio))
    expect(node.attributes['data-m3n-reading-penalty']).toBe(String(expected.penalty))
    expect(xml(node)).toContain(`data-m3n-reading-ratio="${expected.worstRatio}"`)
  })
  it('shares immutable descriptors within a task and isolates candidate anchors', () => {
    const item = projectStaffDocument(analyzeM3N('{4/4}\nN: 1 2 3 4 |||').score).measures[0]!
    const task = createStaffPreparation(), measure = textMeasurer()
    const first = createStaffMeasure(item, true, false, measure, 0.25, 130, task)
    const second = createStaffMeasure(item, true, false, measure, 0.375, 180, task)
    expect(first.prepared).toBe(second.prepared)
    expect(first.entries[0]![0]!.notes[0]).not.toBe(second.entries[0]![0]!.notes[0])
    drawStaffMeasure(first, first.minimum, 0)
    const saved = xml(drawStaffMeasure(second, second.minimum + 80, 20))
    drawStaffMeasure(first, first.minimum + 200, 100)
    expect(xml(drawStaffMeasure(second, second.minimum + 80, 20))).toBe(saved)
    expect(createStaffPreparation().measure(item, true, false, measure)).not.toBe(first.prepared)
  })
  it('shares only identical fragment boundaries within one task', () => {
    const item = projectStaffDocument(analyzeM3N('{4/4}\nN: 1 2 3 4 5 6 7 1e |||').score).measures[0]!
    const first = createStaffMeasureMinimum(false, textMeasurer(), createStaffPreparation())
    const a = first.split!(item, 3.1), b = first.split!(item, 3.9), c = first.split!(item, 4.1)
    expect(a).toEqual(splitStaffMeasure(item, 3.1))
    expect(b).toBe(a)
    expect(c).not.toBe(a)
    const next = createStaffMeasureMinimum(false, textMeasurer(), createStaffPreparation()).split!(item, 3.1)
    expect(next).toEqual(a)
    expect(next).not.toBe(a)
    expect(item.fragment).not.toBe(true)
  })

})


it('counts the opening signature once when planning equal musical measure widths', () => {
  const document = projectStaffDocument(analyzeM3N('{equal-measures=true}{4/4}\nN: 1^^ | 2^^ | 3^^ | 4^^ | 5^^ | 6^^ | 7^^ | 1e^^ |||').score)
  const minimum: StaffMeasureMinimum = (_measure, first) => first ? 90 : 50
  const lines = planStaffLines(document, 350, true, textMeasurer(), .25, minimum)
  expect(lines).toHaveLength(1)
  expect(lines[0]!.measures).toHaveLength(8)
  expect(lines[0]!.minimum).toBe(8 * 50 + 40)
})

it.each([false, true])('retains every exact interval density with incremental musical minima (equal=%s)', equal => {
  const source = '{4/4}\nN: ' + Array.from({ length: 25 }, (_, index) => `1^ 2^ |${index % 7 === 6 ? '{br}' : ''}`).join(' ')
  const document = projectStaffDocument(analyzeM3N(source).score)
  const minimum: StaffMeasureMinimum = (measure, first) => 5 + (measure.number * 17 % 83) / 7 + (first ? 6 + measure.number % 5 / 10 : 0)
  for (const width of [60, 120, 350]) {
    const graph = prepareStaffLineGraph(document, width, equal, textMeasurer(), .25, minimum)
    const capacity = (width - scoreLayoutConfig.staff.contentEdgeInset) / STAFF_SCALE
    const expected = graph.measured.map((_, start) => {
      const intervals = []
      for (let end = start + 1; end <= graph.measured.length; end++) {
        if (end > start + 1 && graph.measured[end - 1]!.measure.force) break
        const members = graph.measured.slice(start, end)
        const bodies = members.map(member => member.body)
        const occupied = (equal ? Math.max(...bodies) * bodies.length : bodies.reduce((a, b) => a + b, 0)) + members[0]!.head
        if (occupied > capacity && end > start + 1) break
        intervals.push({ end, density: occupied / capacity })
      }
      return intervals
    })
    expect(graph.candidates).toEqual(expected)
  }
})
