import { describe, expect, it } from 'vitest'
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { practiceMeasures, scoreExercise, scoreHarmonica } from './score-practice'
import { startTimedSightReading } from './sight-reading'

describe('score practice', () => {
  it('selects written measures, keeps rests and ties, and follows transposition', () => {
    const score = parseM3NDocument('{4/4} 1 2 3 4 | 0 5~ 5 6 | 0 0 0 0 |||')
    expect(practiceMeasures(score)).toHaveLength(3)
    const round = scoreExercise({ score, transpose: 2 }, 2, 2)
    expect(round.answers.map(answer => answer.midi)).toEqual([69, 71])
    expect(round.selection?.key).toBe('D')
    expect(compileScorePerformance(round.selection!.document).notes.map(note => note.start)).toEqual([1, 3])
    expect(() => scoreExercise({ score, transpose: 0 }, 3, 3)).toThrow('休止')
  })
  it('scores each written rest once and accepts an early pickup after silence', () => {
    const score = parseM3NDocument('{4/4} 0 5~ 5 0 | 0 1 2 0 | {rest=2} |||')
    const round = scoreExercise({ score, transpose: 2 }, 1, 3, true)
    expect(round.answers.map(answer => answer.midi)).toEqual([0, 69, 0, 0, 62, 64, 0, 0])
    const { notes } = round.selection!.performance
    expect(notes.map(note => note.end)).toEqual([1, 3, 4, 5, 6, 7, 8, 16])
    const clock = startTimedSightReading(notes, 60, 0, false, true, undefined, true)
    expect(clock.tap(200).timing).toBe('误拍')
    expect(clock.tap(450).errors).toBe(1)
    expect(clock.tap(890).timing).toBe('稍早')
    expect(clock.tap(4950)).toMatchObject({ acceptedNext: true, errors: 1 })
    clock.tap(6000)
    expect(clock.advance(16000)).toMatchObject({ missed: [0], finishedAt: 16000 })
  })
  it('keeps all pitch classes playable outside the standard harmonica register', () => {
    const score = parseM3NDocument('{4/4} 1d 2d 3d 4d |||')
    const { answers } = scoreExercise({ score, transpose: 0 }, 1, 1)
    const { notes } = scoreHarmonica(answers, 'C')
    expect(new Set(notes.map(note => note.midi % 12)).size).toBe(12)
  })
  it('widens rhythm timing symmetrically and scales both thresholds for short notes', () => {
    const judge = (delta: number, duration = 1) => {
      const notes = [0, 1].map(start => ({ start, end: start + duration, pitch: 60, velocity: 64, channel: 0 }))
      notes[0]!.end = 1
      const clock = startTimedSightReading(notes, 60, 0, false, true, undefined, true)
      clock.tap(0)
      return clock.tap(1000 + delta).timing
    }
    expect([-181, -180, -80, 80, 180, 181].map(delta => judge(delta)))
      .toEqual(['过早', '稍早', '精准', '精准', '稍晚', '过晚'])
    expect([50, 51, 112, 113].map(delta => judge(delta, .25))).toEqual(['精准', '稍晚', '稍晚', '过晚'])
  })
  it('matches a tap to one onset even with repeated notes and scores missed beats', () => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4} 1 1 1 1 |||'))
    const clock = startTimedSightReading(notes, 60, 0, false, true, undefined, true)
    expect(clock.tap(10).timing).toBe('精准')
    expect(clock.tap(600).timing).toBe('过早')
    expect(clock.tap(890)).toMatchObject({ acceptedNext: true, timing: '稍早' })
    expect(clock.advance(1000)).toMatchObject({ accepted: true, timing: '稍早' })
    expect(clock.advance(2180).errors).toBe(0)
    expect(clock.advance(2181)).toMatchObject({ index: 2, timing: '漏拍', missed: [2], errors: 1 })
    expect(clock.tap(2250).timing).toBe('过晚')
    expect(clock.advance(3000)).toMatchObject({ missed: [2], errors: 1 })
    expect(clock.tap(3090).timing).toBe('稍晚')
    expect(clock.advance(4000)).toMatchObject({ errors: 1, finishedAt: 4000 })
  })
})
