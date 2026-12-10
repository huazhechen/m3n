import { expect, it } from 'vitest'
import { A4_CONTENT_WIDTH_MM } from '@m3n/notation'
import { scoreLayoutConfig } from './score-layout-config.js'
import { scoreVerticalSpacing, scoreVerticalCost, scoreRhythmicGapWeight, scoreReadingLayout, scoreLyricGapScale, scoreDisplaySpacing } from './layout/policy.js'
import { withScoreWidthCandidatePolicy } from './layout/width-candidate-policy.js'

it('keeps music and lyric floors paired while both reading modes compare the same two tiers', () => {
  for (const compact of [false, true]) {
    expect(scoreReadingLayout(compact).spacingTiers.numbered).toEqual([{ noteGap: 6, lyricGap: 2 }, { noteGap: 18, lyricGap: 4 }])
    expect(scoreReadingLayout(compact).spacingTiers.staff).toEqual([{ noteGap: .8, lyricGap: 2 }, { noteGap: 2.4, lyricGap: 4 }])
  }
  const { widthRange: comfortableRange, pageCostWeight: comfortableWeight, ...comfortable } = scoreReadingLayout(false)
  const { widthRange: compactRange, pageCostWeight: compactWeight, ...compact } = scoreReadingLayout(true)
  expect(comfortable).toEqual(compact)
  expect(comfortableRange).toEqual({ minimum: 540, maximum: 640, step: 10 })
  expect(compactRange).toEqual({ minimum: 540, maximum: 720, step: 10 })
  expect(comfortableWeight).toBe(1)
  expect(compactWeight).toBe(2)
})

it('preserves the configured staff space and physical print readability', () => {
  const staffHeight = scoreLayoutConfig.staff.music
  expect(staffHeight / 4).toBe(7.5)
  const widestAutomaticWidth = scoreLayoutConfig.pageWidth.maximum
  expect(staffHeight / 4 * A4_CONTENT_WIDTH_MM / widestAutomaticWidth).toBeGreaterThanOrEqual(1.6)
})
it('uses notation-specific vertical bounds and crowding spans', () => {
  for (const notation of ['numbered', 'staff'] as const) {
    const spacing = scoreVerticalSpacing(notation)
    expect(spacing.minimum).toBeCloseTo(notation === 'staff' ? 2 * scoreLayoutConfig.staff.space : .5 * scoreLayoutConfig.numbered.music)
    expect(spacing.comfortable).toBeCloseTo(spacing.minimum * (notation === 'staff' ? 1.5 : 2))
    expect(spacing.maximum).toBeCloseTo(spacing.minimum * (notation === 'staff' ? 2 : 3))
    expect(scoreVerticalCost(spacing.minimum, spacing)).toBeCloseTo(.25)
    expect(scoreVerticalCost(spacing.comfortable, spacing)).toBe(0)
    expect(scoreVerticalCost(spacing.maximum, spacing)).toBe(0)
  }
})

it('uses one M as the numbered crowding span while keeping continuous reading at one M', () => {
  const vertical = scoreVerticalSpacing('numbered')
  for (const [gap, cost] of [[12, .25], [15, .140625], [18, .0625], [21, .015625], [24, 0], [36, 0]]) {
    expect(scoreVerticalCost(gap!, vertical)).toBe(cost)
    withScoreWidthCandidatePolicy(scoreReadingLayout(true), () => expect(scoreVerticalCost(gap!, vertical)).toBe(cost))
  }
  expect(scoreDisplaySpacing('numbered', false)).toEqual({ coreGap: 24 })
  expect(scoreDisplaySpacing('staff', false)).toEqual({ coreGap: 22.5 })
  expect(scoreLyricGapScale(24)).toBe(.5)
  expect(scoreLyricGapScale(24, 'staff')).toBe(.75)
})

it('gives onset duration the larger share while keeping equal durations and controls stable', () => {
  expect(scoreRhythmicGapWeight(1, 1)).toBe(1)
  expect(scoreRhythmicGapWeight(undefined, undefined)).toBe(1)
  expect(scoreRhythmicGapWeight(0, 0)).toBe(1)
  expect(scoreRhythmicGapWeight(.5, .5, .5)).toBeCloseTo(Math.sqrt(.5) * .5)
  expect(scoreRhythmicGapWeight(.5, .5, .75)).toBeCloseTo(Math.sqrt(.5) * .75)
  expect(scoreRhythmicGapWeight(1.5, .5) / scoreRhythmicGapWeight(.5, 1.5)).toBeCloseTo(3 ** .25)
  expect(scoreRhythmicGapWeight(.5, 1)).toBeLessThan(scoreRhythmicGapWeight(1, .5))
})

it('supports equal duration shares for numbered spacing without changing staff defaults', () => {
  expect(scoreRhythmicGapWeight(1.5, .5, 1, .5)).toBeCloseTo(.75 ** .25)
  expect(scoreRhythmicGapWeight(.5, 1.5, 1, .5)).toBeCloseTo(.75 ** .25)
  expect(scoreRhythmicGapWeight(.5, .5, .75, .5)).toBeCloseTo(Math.sqrt(.5) * .75)
})

it('keeps shared gaps and type fixed when S changes, while staff geometry scales', () => {
  const staff = scoreLayoutConfig.staff, previous = staff.space
  const shared = () => ({ vertical: scoreVerticalSpacing('numbered'), attachment: staff.attachmentGap,
    lyric: staff.lyricGap, annotation: staff.annotationGap, chord: staff.chordGap,
    title: staff.title, text: staff.text })
  try {
    const before = shared(), bass = staff.engine.bassY, vertical = scoreVerticalSpacing('staff')
    staff.space *= 1.5
    expect(shared()).toEqual(before)
    expect(scoreVerticalSpacing('staff')).toEqual({ minimum: vertical.minimum * 1.5, comfortable: vertical.comfortable * 1.5, maximum: vertical.maximum * 1.5 })
    expect(staff.engine.bassY).toBeCloseTo(bass * 1.5)
    expect(staff.music).toBeCloseTo(4 * staff.space)
  } finally { staff.space = previous }
})

it('uses linear short staff durations and square-root long durations with directed geometric pairs', () => {
  const weight = scoreLayoutConfig.staff.rhythmicWeight
  for (const duration of [.0625, .125, .25, .5, 1]) {
    expect(weight(duration)).toBe(duration)
    expect(scoreRhythmicGapWeight(duration, duration, 1, .75, weight)).toBeCloseTo(duration)
  }
  for (const duration of [1.5, 2, 4, 8]) {
    expect(weight(duration)).toBe(Math.sqrt(duration))
    expect(scoreRhythmicGapWeight(duration, duration, 1, .75, weight)).toBeCloseTo(Math.sqrt(duration))
  }
  expect(scoreRhythmicGapWeight(.5, 2, 1, .75, weight)).toBeCloseTo(.5 ** .75 * Math.sqrt(2) ** .25)
  expect(scoreRhythmicGapWeight(2, .5, 1, .75, weight)).toBeCloseTo(Math.sqrt(2) ** .75 * .5 ** .25)
  expect(scoreRhythmicGapWeight(undefined, undefined, 1, .75, weight)).toBe(1)
  expect(scoreRhythmicGapWeight(.5, .5, .75, .5)).toBeCloseTo(Math.sqrt(.5) * .75)
})

it('scales in-score staff text and brackets with S while keeping shared headings fixed', () => {
  const staff = scoreLayoutConfig.staff, previous = staff.space
  const keys = ['tupletFontSize', 'voltaLabel', 'repeatCount', 'fingering', 'measureNumber', 'octave',
    'expression', 'chord', 'annotation', 'sectionLabel', 'tempo', 'navigation', 'fine', 'restCount',
    'dynamic', 'navigationGlyphHeight', 'tupletHookLength', 'tupletStroke', 'voltaStroke', 'voltaTextInset'] as const
  try {
    const before = keys.map(key => staff[key])
    const numbered = keys.filter(key => key in scoreLayoutConfig.numbered).map(key => Reflect.get(scoreLayoutConfig.numbered, key))
    staff.space *= 1.5
    keys.forEach((key, i) => expect(staff[key], key).toBeCloseTo(before[i]! * 1.5))
    expect(keys.filter(key => key in scoreLayoutConfig.numbered).map(key => Reflect.get(scoreLayoutConfig.numbered, key))).toEqual(numbered)
  } finally { staff.space = previous }
})
