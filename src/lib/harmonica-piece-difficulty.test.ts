import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { evaluateHarmonicaPiece, pieceDistance, pieceRecommendationColor } from './harmonica-piece-difficulty'

describe('harmonica piece difficulty', () => {
  it('uses the entire performance including modulations and repeats', () => {
    const first = parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 4 |||')
    const modulated = parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 4 | {key=A} 1 2 3 4 |||')
    const repeated = parseM3NDocument('{key=C} {4/4}\nN: ||: 1 2 3 4 :||')
    const a = evaluateHarmonicaPiece(first)[0]!
    const b = evaluateHarmonicaPiece(modulated)[0]!
    const c = evaluateHarmonicaPiece(repeated)[0]!
    expect(b.notes).toBeGreaterThan(a.notes)
    expect(b.score).not.toBe(a.score)
    expect(c.notes).toBe(a.notes * 2)
  })
  it('weights fast passages more strongly and respects tempo changes', () => {
    const slow = parseM3NDocument('{key=C} {60qpm} {4/4}\nN: ((1 2 3 4)) ((5 6 7 1e)) 2 3 |||')
    const fast = parseM3NDocument('{key=C} {180qpm} {4/4}\nN: ((1 2 3 4)) ((5 6 7 1e)) 2 3 |||')
    const change = parseM3NDocument('{key=C} {60qpm} {4/4}\nN: 1 2 3 4 | {180qpm} ((1 2 3 4)) ((5 6 7 1e)) 2 3 |||')
    expect(evaluateHarmonicaPiece(fast)[0]!.score).toBeGreaterThan(evaluateHarmonicaPiece(slow)[0]!.score)
    const unchanged = parseM3NDocument('{key=C} {60qpm} {4/4}\nN: 1 2 3 4 | ((1 2 3 4)) ((5 6 7 1e)) 2 3 |||')
    expect(evaluateHarmonicaPiece(change)[0]!.score).toBeGreaterThan(evaluateHarmonicaPiece(unchanged)[0]!.score)
  })
  it('marks out-of-range notes and keeps distance symmetric', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 1dd 2 3 4 |||')
    const value = evaluateHarmonicaPiece(score)[0]!
    expect(value.outOfRange).toBeGreaterThan(0)
    expect(pieceRecommendationColor(value, 0)).toBe('#dedede')
    expect(pieceDistance(11, 0)).toBe(1)
    expect(pieceDistance(0, 11)).toBe(1)
  })
  it('returns unavailable for scores without pitched melody', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 0 0 0 0 |||')
    expect(evaluateHarmonicaPiece(score).every(value => value === undefined)).toBe(true)
  })
})
