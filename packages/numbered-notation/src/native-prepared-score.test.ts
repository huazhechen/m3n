import { NativeLayoutTask } from './native-layout-task.js'
import { NumberedTextMeasurementCache } from './native-measure.js'
import { measureNumberedWidth } from './width-measurement.mjs'
import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { NativeNumberedNotationScore, numberedLayoutQuality, PreparedNumberedNotationScore, renderSharedNumberedNotationScores, renderSharedPreparedNumberedNotationScores } from './native-score.js'
import { scoreHorizontalComfort, scoreFullWidthSpacing, scoreReadingLayout } from './layout/index.js'

describe('prepared export layouts', () => {
  it.each([
    '{title="旋律"}{4/4}\nN: 1 2 3 4 |{br} (5 6) 7 1u |||\nL: 春天 来到 这里',
    '{title="基本功"}{equal-measures=true}{4/4}\nN: ' + '1 2 3 4 |{br} '.repeat(45),
    '{title="低音"}{3/4}\nN: ||: 1 2 3 |{br} 4 5 6 :||\nB: 1d 2d 3d | 4d 5d 6d |',
  ])('matches fresh paged and continuous renders across repeated mode changes', source => {
    const document = parseM3NDocument(source)
    const options = { width: 640, pageMargin: 0 }
    const timings: Record<string, number> = {}
    const prepared = new PreparedNumberedNotationScore(document, options, timings)
    const fresh = (paged: boolean, coreGap?: number) => NativeNumberedNotationScore.create(document).render({ ...options, paged, coreGap })
    const paged = fresh(true), continuous = fresh(false)
    const quality = numberedLayoutQuality(document, { ...options, paged: true })
    expect(prepared.quality).toEqual(quality)
    const lines = prepared.layoutInfo().lines, comfort = scoreHorizontalComfort()
    const spacing = scoreFullWidthSpacing(lines, comfort)
    expect(spacing.spacingCost).toBeCloseTo(quality.spacingCost, 12)
    lines[0]!.fullWidthRhythmicGaps.length = 0
    expect(prepared.layoutInfo().lines[0]!.fullWidthRhythmicGaps.length).toBeGreaterThan(0)
    expect(timings.layoutTrials).toBeGreaterThan(0)
    expect(timings.projectionMs).toBeGreaterThanOrEqual(0)
    for (const name of ['scoreProjectionMs', 'headerGeometryMs', 'relationsMs', 'voltasMs', 'lyricsPlacementMs'])
      expect(timings[name]).toBeGreaterThanOrEqual(0)
    expect(prepared.pageCount).toBe(paged.length)
    expect(prepared.continuousHeight()).toBe(Number(/^<svg\b[^>]*\bheight="([^"]+)"/.exec(continuous[0]!)![1]))
    expect(prepared.renderPaged()).toEqual(paged)
    expect(prepared.renderContinuous()).toEqual(continuous)
    expect(prepared.renderContinuous(32)).toEqual(fresh(false, 32))
    expect(prepared.renderPaged(32)).toEqual(fresh(true, 32))
    expect(prepared.renderPaged()).toEqual(paged)
    expect(prepared.quality).toEqual(quality)
  })

  it('fits the same shared pages and preserves standalone renders after sharing', () => {
    const documents = [3, 4].map(rows => parseM3NDocument('{4/4}\nN: ' + '1 2 3 4 |{br} '.repeat(rows)))
    const options = { width: 640, pageMargin: 0 }
    const prepared = documents.map(document => new PreparedNumberedNotationScore(document, options))
    expect(renderSharedPreparedNumberedNotationScores(prepared)).toEqual(renderSharedNumberedNotationScores(documents, options))
    prepared.forEach((score, index) => expect(score.renderPaged()).toEqual(NativeNumberedNotationScore.create(documents[index]!).render({ ...options, paged: true })))
    expect(() => renderSharedPreparedNumberedNotationScores([prepared[0]!, new PreparedNumberedNotationScore(documents[0]!, { ...options, width: 540 })])).toThrow('相同版宽')
    expect(() => renderSharedPreparedNumberedNotationScores(Array(20).fill(prepared[0]))).toThrow('最小核心行距')
  })
  it.each([2, 3])('keeps one N and exactly 1.2N between %i scores, leaving excess space at the page tail', count => {
    const documents = Array.from({ length: count }, (_, index) => parseM3NDocument(`{title="曲目${index}"}{4/4}\nN: 1 2 3 4 |||`))
    const options = { width: 640, pageMargin: 0 }
    const scores = documents.map(document => new PreparedNumberedNotationScore(document, options))
    const result = renderSharedPreparedNumberedNotationScores(scores)
    expect(result.coreGap).toBeCloseTo(36)
    expect(result.scoreGap).toBeCloseTo(1.2 * result.coreGap)
    expect(result.trailingGap).toBeGreaterThan(0)
    const heights = scores.map(score => score.continuousHeight(result.coreGap))
    expect(heights.reduce((a, b) => a + b, 0) + result.scoreGap * (count - 1) + result.trailingGap).toBeCloseTo(Math.floor(640 * 273 / 186), 8)
    expect(result.usedHeight).toBe(Math.floor(640 * 273 / 186))
    expect(result.markup).toEqual(documents.map(document => NativeNumberedNotationScore.create(document).render({ ...options, paged: false, coreGap: result.coreGap })[0]))
  })

})


it('transfers only cloneable winning decisions into an independent final score', () => {
  const document = parseM3NDocument('{title="计划"}{2/4}\nN: {lg}' + '1 (2 3) | '.repeat(8) + '{/}1^ |||')
  const options = { width: 528, pageMargin: 0, measureNumbers: true }
  const measured = PreparedNumberedNotationScore.measure(document, options)
  const plan = structuredClone(measured.detachPlan()!)
  const restored = PreparedNumberedNotationScore.fromPlan(document, options, plan)
  const reference = new PreparedNumberedNotationScore(document, options)
  expect(restored.quality).toEqual(reference.quality)
  expect(restored.pageCount).toBe(reference.pageCount)
  expect(restored.renderPaged()).toEqual(reference.renderPaged())
  expect(restored.renderContinuous()).toEqual(reference.renderContinuous())
  expect(restored.renderPaged()).toEqual(reference.renderPaged())
  expect(() => PreparedNumberedNotationScore.fromPlan(document, { ...options, width: 624 }, plan)).toThrow('版宽不匹配')
})

it('counts forced breaks inside a numbered volta independently of its entrance', () => {
  const score = parseM3NDocument('{2/4}\nN: ||: 1 2 |\n---V1\nN: 3 4 :||{br}\n---V2\nN: 5 6 |{br} 3 2 |{br} 1 1 |||')
  expect(new PreparedNumberedNotationScore(score, { width: 640 }).quality.voltaSplitCost).toBe(.02)
})

it.each([false, true])('reuses width geometry across paper weights without retaining the prior winner, fixedDo=%s', fixedDo => {
  const score = parseM3NDocument('{4/4}\nN: ' + '1 (2 3) 4 5 6 | '.repeat(24) + '1^ |||')
  const settings = { fixedDo, layoutTask: new NativeLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache() }
  const geometryKey = {}
  for (const compact of [false, true, false]) {
    const { pageCostWeight, fontCostRange } = scoreReadingLayout(compact)
    const candidatePolicy = { pageCostWeight, fontCostRange, geometryKey }
    const reused = measureNumberedWidth(score, 640, { settings, candidatePolicy })
    const fresh = measureNumberedWidth(score, 640, { settings, candidatePolicy: { ...candidatePolicy, geometryKey: {} } })
    expect(reused.prepared.detachPlan()).toEqual(fresh.prepared.detachPlan())
  }
})
