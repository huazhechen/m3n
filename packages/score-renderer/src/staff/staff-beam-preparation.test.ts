import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation, createStaffMeasure, drawStaffMeasure } from './staff-engine.js'
import { SvgGeometry, textMeasurer, xml } from './layout-svg.js'

it.each([
  '{key=G}{4/4}\nN: ((7 1e 7 1e)) 3{tip} (4 5) 6 | ((6 7 6 7)) 1 2 3 |\nL: 啊 啊 啊 啊 啊 啊 啊 啊',
  '{4/4}\nN: ((7 1e 7 1e)) 2 {key=G} 3 4 |\nB: ((7d 1 7d 1)) 2d 3d 4d |',
  '{4/4}\nN: ((6# 7 6# 7)) ([123:2]) 4{ac(5 6)} 5 |',
])('keeps fixed-direction preparation immutable across spacing and width changes: %s', source => {
  const document = projectStaffDocument(analyzeM3N(source).score), measure = textMeasurer()
  const task = createStaffPreparation(document)
  for (const item of document.measures) for (const first of [false, true]) {
    const prepared = task.measure(item, first, document.hasBass, measure), snapshot = structuredClone(prepared)
    for (const spacing of [.6, 1.8]) for (const extra of [0, 73.12345]) {
      const actual = createStaffMeasure(item, first, document.hasBass, measure, spacing, 171.234, task)
      const reference = createStaffMeasure(item, first, document.hasBass, measure, spacing, 171.234, createStaffPreparation(document))
      const a = drawStaffMeasure(actual, actual.minimum + extra, -19.3333, false, true)
      const b = drawStaffMeasure(reference, reference.minimum + extra, -19.3333)
      expect(xml(a)).toBe(xml(b))
      expect(new SvgGeometry(a, measure).pieces(a)).toEqual(new SvgGeometry(b, measure).pieces(b))
    }
    expect(task.measure(item, first, document.hasBass, measure)).toBe(prepared)
    expect(prepared).toEqual(snapshot)
  }
})
