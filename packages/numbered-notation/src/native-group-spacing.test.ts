import { scoreRhythmicGapWeight } from './layout/policy.js'
import { parseM3NDocument } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { measureNativeHorizontal, nativeBarMetrics, nativeHorizontalSpacing, nativeRhythmicSpacing, placeNativeHorizontal } from './native-horizontal.js'
import { DefaultTextMeasurer } from './native-measure.js'
import { relationsFor } from './native-relation-plan.js'
import { projectNativeScore } from './native-model.js'

const options = { minimumNoteGap: 9, minimumNoteGapFloor: 0}
const project = (notes: string) => {
  const result = projectNativeScore(parseM3NDocument(`{4/4}\nN: ${notes} |||`), { textMeasurer: new DefaultTextMeasurer() })
  return { ...result.measures[0]!, lastFragment: false }
}
const clearance = (measure: ReturnType<typeof project>, index: number) => {
  const left = measure.columns[index]!, right = measure.columns[index + 1]!
  return right.x - left.x - left.glyphs[0]!.musicRight! - right.glyphs[0]!.musicLeft!
}

describe('minimum-only 8px clearance', () => {
  it.each([
    ['1 2', 8],
    ['(1 2)', 8 * Math.sqrt(.5) * .75],
    ['((1 2))', 3],
  ])('retains rhythm and grouping for %s without compression', (notes, minimum) => {
    const measure = project(notes), options = { minimumNoteGap: 8 }
    const spacing = nativeHorizontalSpacing([measure], options)
    placeNativeHorizontal([measure], options, 0, spacing.minimumWidth)
    expect(clearance(measure, 0)).toBeCloseTo(minimum, 8)
    for (const extra of [16, 32]) {
      placeNativeHorizontal([measure], options, 0, spacing.minimumWidth + extra)
      expect(clearance(measure, 0)).toBeCloseTo(minimum + extra, 8)
    }
    placeNativeHorizontal([measure], options, 0, spacing.minimumWidth / 2)
    expect(clearance(measure, 0)).toBeCloseTo(minimum, 8)
  })
})

describe('balanced group boundary clearance', () => {
  it.each(['(1 2) | ((3 4)) |||', '1^^ | 2^^ |||'])('keeps both barline sides independent of adjacent durations: %s', notes => {
    for (const minimumNoteGap of [8, 12, 16]) {
      const projection = projectNativeScore(parseM3NDocument(`{4/4}\nN: ${notes}`), { textMeasurer: new DefaultTextMeasurer() })
      const options = { minimumNoteGap }
      const minimum = nativeHorizontalSpacing(projection.measures, options).minimumWidth
      const gaps = (width: number) => {
        placeNativeHorizontal(projection.measures, options, 0, width)
        const [left, right] = projection.measures
        const last = left!.columns.at(-1)!.glyphs[0]!, first = right!.columns[0]!.glyphs[0]!
        const bar = nativeBarMetrics('single'), x = left!.barX!
        return [x - bar.anchor - last.x - last.musicRight!, first.x - first.musicLeft! - x - (bar.width - bar.anchor)]
      }
      const compact = gaps(minimum), expanded = gaps(minimum + 240)
      compact.forEach(gap => expect(gap).toBeCloseTo(12, 8))
      expect(expanded[0]).toBeCloseTo(compact[0]!, 8)
      expect(expanded[0]! - compact[0]!).toBeCloseTo(expanded[1]! - compact[1]!, 8)
    }
  })

  it.each(['([123:2]) ([234:2]) ([345:2]) ([456:2])', '((1234)) ((2345)) ((3456)) ((4567))'])('scales ungrouped short-note clearance by duration: %s', notes => {
    const measure = project(notes)
    measureNativeHorizontal([measure], options)
    placeNativeHorizontal([measure], options, 0, measure.minimum)
    const boundary = notes.startsWith('([') ? 2 : 3
    expect(clearance(measure, boundary)).toBeCloseTo(9 * Math.sqrt(measure.columns[boundary]!.glyphs[0]!.beats), 8)
    expect(clearance(measure, 0)).toBeLessThan(clearance(measure, boundary))
  })

  it('uses balanced pair minima for unequal-duration independent attacks', () => {
    const measure = project('1. (2) 3 4')
    measureNativeHorizontal([measure], options)
    placeNativeHorizontal([measure], options, 0, measure.minimum)
    expect(clearance(measure, 0)).toBeCloseTo(9 * scoreRhythmicGapWeight(1.5, .5, 1, .5), 8)
  })

  it('keeps group-internal justification growth at three quarters of the group-boundary growth', () => {
    const measure = project('([123:2]) ([234:2]) ([345:2]) ([456:2])')
    const gaps = (width: number) => {
      placeNativeHorizontal([measure], options, 0, width)
      return [clearance(measure, 0), clearance(measure, 2)]
    }
    const small = gaps(500), large = gaps(700)
    expect((large[0]! - small[0]!) / (large[1]! - small[1]!)).toBeCloseTo(.75, 8)
  })

  it('allocates surplus using square-root durations even when attack minima are equal', () => {
    const measure = project('1. (2) 3 4')
    const gaps = (width: number) => {
      placeNativeHorizontal([measure], options, 0, width)
      return [clearance(measure, 0), clearance(measure, 2)]
    }
    const small = gaps(500), large = gaps(700)
    expect((large[0]! - small[0]!) / (large[1]! - small[1]!))
      .toBeCloseTo(scoreRhythmicGapWeight(1.5, .5, 1, .5), 8)
  })

  it('does not increase rhythm weights for lyrics, accidentals or parentheses', () => {
    const growth = (source: string) => {
      const document = parseM3NDocument(source)
      const projection = projectNativeScore(document, { textMeasurer: new DefaultTextMeasurer() })
      relationsFor(document, projection)
      const gaps = (width: number) => {
        placeNativeHorizontal(projection.measures, options, 0, width)
        return projection.measures[0]!.columns.slice(1).map((column, index) => column.x - projection.measures[0]!.columns[index]!.x)
      }
      const small = gaps(700), large = gaps(900)
      return large.map((gap, index) => gap - small[index]!)
    }
    const plain = growth('{4/4}\nN: 1. (2) 3 4 |||')
    const decorated = growth('{4/4}\nN: {inst}1#. (2) 3 4{/} |||\nL: (春风吹过山间) 花 开 了')
    decorated.forEach((gap, index) => expect(gap).toBeCloseTo(plain[index]!, 8))
  })

  it('uses constant structural bar clearance independent of rhythmic spacing', () => {
    const { measures } = projectNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||'), { textMeasurer: new DefaultTextMeasurer() })
    measureNativeHorizontal(measures, options)
    const gaps = (width: number) => {
      placeNativeHorizontal(measures, options, 0, width)
      const measure = measures[0]!, last = measure.columns.at(-1)!.glyphs[0]!
      return [clearance(measure, 2), measure.barX! - last.x - last.musicRight! - nativeBarMetrics('single').anchor]
    }
    const minimum = gaps(measures.reduce((sum, measure) => sum + measure.minimum, 0))
    expect(minimum[0]).toBeCloseTo(9, 8)
    expect(minimum[1]).toBeCloseTo(12, 8)
    const small = gaps(700), large = gaps(900)
    expect(large[1]! - small[1]!).toBeCloseTo(0, 8)
    expect(large[0]! - small[0]!).toBeGreaterThan(0)
    expect(measures[0]!.beats).toBe(4)
  })
})

it.each([8, 16])('balances both sides of a syncopation at gap %s in both minima and stretch', minimumNoteGap => {
  const measure = project('(1) 2 (3)')
  const options = { minimumNoteGap }
  const spacing = nativeHorizontalSpacing([measure], options)
  for (const extra of [0, 80]) {
    placeNativeHorizontal([measure], options, 0, spacing.minimumWidth + extra)
    const first = clearance(measure, 0), second = clearance(measure, 1)
    expect(second / first).toBeCloseTo(1, 8)
  }
})

it.each([8, 12, 16])('keeps instrumental outer gaps fixed while internal music stretches at spacing %s', minimumNoteGap => {
  const document = parseM3NDocument('{4/4}\nN: 1 {inst}2 3{/} 4 |||')
  const projection = projectNativeScore(document, { textMeasurer: new DefaultTextMeasurer() })
  relationsFor(document, projection)
  const measure = projection.measures[0]!, options = { minimumNoteGap }
  const minimum = nativeHorizontalSpacing([measure], options).minimumWidth
  const gaps = (width: number) => {
    placeNativeHorizontal([measure], options, 0, width)
    return [0, 1, 2].map(index => clearance(measure, index))
  }
  const compact = gaps(minimum), expanded = gaps(minimum + 200)
  expect(nativeRhythmicSpacing([measure], options, minimum + 200).gaps).toHaveLength(1)
  const glyphs = measure.columns.map(column => column.glyphs[0]!)
  expect(compact[0]! - glyphs[1]!.parenthesisLeft!).toBeCloseTo(12, 8)
  expect(compact[2]! - glyphs[2]!.parenthesisRight!).toBeCloseTo(12, 8)
  expect(expanded[0]).toBeCloseTo(compact[0]!, 8)
  expect(expanded[2]).toBeCloseTo(compact[2]!, 8)
  expect(expanded[1]! - compact[1]!).toBeCloseTo(200, 8)
})
