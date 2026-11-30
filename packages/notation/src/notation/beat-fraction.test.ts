import { expect, it } from 'vitest'
import { beatBoundary, beatFraction, addBeatFractions } from './beat-fraction.js'
import { parseM3NDocument } from '../m3n-direct.js'
import { compileScorePerformance } from '../performance.js'

it('adds exact rational beats and falls back safely for out-of-range inputs', () => {
  const a = beatFraction(1, 3)!, b = beatFraction(2, 3)!
  expect(addBeatFractions(a, b)).toEqual({ numerator: 1, denominator: 1 })
  expect(beatFraction(Number.MAX_SAFE_INTEGER + 1)).toBeUndefined()
  expect(beatBoundary(2 ** 52, .25, 1, 3)).toBe(2 ** 52 + .25 / 3)
})
it('shares exactly identical tuplet boundaries between sounding notes and highlights', () => {
  const document = parseM3NDocument('{1/4}\nN: ' + '[1 2 3 4 5 6 7:1] | '.repeat(40) + '1 |||')
  const performance = compileScorePerformance(document)
  expect(performance.notes).toHaveLength(performance.elements.length)
  performance.notes.forEach((note, index) => {
    expect(note.start).toBe(performance.elements[index]!.start)
    expect(note.end).toBe(performance.elements[index]!.end)
    if (index) expect(note.start).toBe(performance.notes[index - 1]!.end)
  })
  expect(performance.beats).toBe(41)
})
