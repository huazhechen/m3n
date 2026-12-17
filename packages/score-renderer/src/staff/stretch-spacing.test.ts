import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { scoreStretchForce, scoreStretchAtForce, mergeScoreStretch } from '@m3n/numbered-notation/layout'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasureMinimum, prepareStaffLineGraph, staffLineExtras } from './line-layout.js'
import { createStaffPreparation, createStaffMeasure, drawStaffMeasure, staffSpacingPositions, staffSpacingStretch } from './staff-engine.js'
import type { MeasureText } from './layout-svg.js'
const measureText: MeasureText = (text, size) => ({ width: text.length * size, left: 0, right: text.length * size, ascent: size * .8, descent: size * .2 })
it('uses one shared force across lyric-heavy and music-only measures, in scoring and drawing', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: Spring summer autumn winter').score)
  const graph = prepareStaffLineGraph(doc, 5000, false, measureText, .8)
  const line = graph.makeLines([2], false)[0]!
  line.target = line.minimum + 10
  const extras = staffLineExtras(line, false)
  const curves = line.measures.map((member, index) => member.stretch![index === 0 ? 1 : 0])
  const force = scoreStretchForce(mergeScoreStretch(curves), 10)
  expect(extras.reduce((a, b) => a + b, 0)).toBeCloseTo(10)
  expect(extras[0]! / line.measures[0]!.weight).toBeLessThan(extras[1]! / line.measures[1]!.weight)
  const preparation = createStaffPreparation(doc)
  line.measures.forEach((member, index) => {
    expect(extras[index]).toBeCloseTo(scoreStretchAtForce(curves[index]!, force))
    const model = createStaffMeasure(member.measure, index === 0, false, measureText, .8, 0, preparation)
    expect(staffSpacingStretch(model.prepared, .8)).toEqual(curves[index])
    const positions = staffSpacingPositions(model.prepared, .8, extras[index]!)
    drawStaffMeasure(model, model.minimum + extras[index]!, 0)
    const notes = model.entries[0]!
    const delta = notes.map(entry => entry.notes[0]!.x)
    for (let i = 1; i < delta.length; i++) expect(delta[i]! - delta[0]!).toBeCloseTo(positions[i]! - positions[0]!)
  })
  const equal = staffLineExtras(line, true)
  expect(line.measures[0]!.body + equal[0]!).toBeCloseTo(line.measures[1]!.body + equal[1]!)
})

it.each([false, true])('keeps candidate-only spacing graphs exact with equal measures %s', equal => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\n===练习段落{br}\nN: 1# 2 3 4 | ([5 6 7:2]) 1e 2e 3e | {br}4e 5e 6e 7e |||\nB: 1d 2d 3d 4d | 5d 6d 7d 1 | 2 3 4 5 |||\nL: 春 天 花 开 山 川 天 地').score)
  for (const width of [180, 528, 720]) for (const spacing of [.8, 1.6, 2.4]) {
    const minimum = createStaffMeasureMinimum(doc.hasBass, measureText)
    const full = prepareStaffLineGraph(doc, width, equal, measureText, spacing, minimum)
    const candidates = prepareStaffLineGraph(doc, width, equal, measureText, spacing,
      Object.assign((...args: Parameters<typeof minimum>) => minimum(...args), minimum, {
        stretch: () => { throw new Error('Drawing curves must not be needed to select breaks') },
      }), undefined, { candidatesOnly: true })
    expect(candidates.candidates).toEqual(full.candidates)
    expect(candidates.measured.map(({ stretch: _, ...member }) => member))
      .toEqual(full.measured.map(({ stretch: _, ...member }) => member))
    // The fragments returned by row planning still produce precisely the
    // full drawing descriptors when passed to the engraving graph.
    const canonical = prepareStaffLineGraph(doc, width, equal, measureText, .8, minimum, candidates.measured.map(m => m.measure))
    const expected = prepareStaffLineGraph(doc, width, equal, measureText, .8, minimum, full.measured.map(m => m.measure))
    const ends = canonical.measured.map((_, index) => index + 1)
    expect(canonical.makeLines(ends)).toEqual(expected.makeLines(ends))
  }
})

it.each(['(3 1 1 3 4 5 6 7)', '(3 4# 5 6 3 4# 5 6)'])('uses reserved ink toward equal rhythmic advances in %s', music => {
  const doc = projectStaffDocument(analyzeM3N(`{4/4}\nN: ${music} |||`).score)
  const model = createStaffMeasure(doc.measures[0]!, true, false, measureText, .8)
  const advances = (extra: number) => {
    const x = staffSpacingPositions(model.prepared, .8, extra)
    return x.slice(1).map((right, i) => right - x[i]!)
  }
  const hard = advances(0)
  expect(hard[0]!).toBeGreaterThan(hard[4]!)
  const tight = advances(1)
  expect(tight[0]).toBeCloseTo(hard[0]!, 8)
  expect(tight[4]!).toBeGreaterThan(hard[4]!)
  const loose = advances(500)
  for (const [i, gap] of loose.entries()) {
    expect(gap).toBeCloseTo(loose[0]!, 8)
    expect(gap).toBeGreaterThanOrEqual(hard[i]!)
  }
})

it('justifies staff examples up to each section ending', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\n===A\nN: 1 2 3 4 |{br} 4 3 2 1 ||\n===B\nN: 2 3 4 5 |||').score)
  const graph = prepareStaffLineGraph(doc, 600, false, measureText, .8, undefined, undefined, { naturalSpacing: true })
  const lines = graph.makeLines([1, 2, 3])
  const full = graph.makeLines([1, 2, 3], false)
  expect(lines[0]!.target).toBe(full[0]!.target)
  for (const index of [1, 2]) expect(lines[index]!.target).toBeLessThan(full[index]!.target / 2)
})
