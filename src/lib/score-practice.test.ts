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
  it('keeps all pitch classes playable outside the standard harmonica register', () => {
    const score = parseM3NDocument('{4/4} 1d 2d 3d 4d |||')
    const { answers } = scoreExercise({ score, transpose: 0 }, 1, 1)
    const { notes } = scoreHarmonica(answers, 'C')
    expect(new Set(notes.map(note => note.midi % 12)).size).toBe(12)
  })
  it('matches a tap to one onset even with repeated notes and scores missed beats', () => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4} 1 1 1 1 |||'))
    const clock = startTimedSightReading(notes, 60, 0)
    expect(clock.tap(10).timing).toBe('准确')
    expect(clock.tap(600).timing).toBe('偏早')
    expect(clock.tap(930).acceptedNext).toBe(true)
    expect(clock.tap(2250).timing).toBe('偏晚')
    expect(clock.advance(3000)).toMatchObject({ timing: '漏拍', missed: [2] })
    expect(clock.tap(3000).timing).toBe('准确')
    expect(clock.advance(4000)).toMatchObject({ errors: 1, finishedAt: 4000 })
  })
})
