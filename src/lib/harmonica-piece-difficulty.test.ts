import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { evaluateHarmonicaPiece, pieceRecommendationColor } from './harmonica-piece-difficulty'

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
  it('reduces fast breath switching while retaining slur costs', () => {
    const evaluate = (tempo: number, notes: string) => evaluateHarmonicaPiece(parseM3NDocument(`{key=C} {${tempo}qpm} {4/4}\nN: ${notes} |||`))[0]!
    const slow = evaluate(60, '1 2 1 2')
    const fast = evaluate(180, '((1 2 1 2))')
    const slurred = evaluate(180, '{lg}((1 2 1 2)){/}')
    expect(fast.movement).toBeLessThan(slow.movement)
    expect(slurred.movement).toBeGreaterThan(fast.movement)
    const partial = evaluate(180, '([1 {lg}2 1{/} 2:4])')
    const plain = evaluate(180, '([1 2 1 2:4])')
    expect(partial.movement).toBeGreaterThan(plain.movement)
  })
  it('adds bounded fatigue for sustained alternation and preserves repeats', () => {
    const evaluate = (notes: string) => evaluateHarmonicaPiece(parseM3NDocument(`{key=C} {180qpm} {4/4}\nN: ${notes} |||`))[0]!
    const short = evaluate('((1 2 1 2))')
    const long = evaluate('((1 2 1 2)) ((1 2 1 2)) ((1 2 1 2))')
    expect(long.movement).toBeGreaterThan(short.movement)
    expect(long.movement).toBeLessThan(short.movement + 3)
    const repeated = evaluate('||: {lg}((1 2 1 2)){/} :||')
    expect(repeated.notes).toBe(8)
    expect(repeated.movement).toBeGreaterThan(evaluate('||: ((1 2 1 2)) :||').movement)
  })
  it('marks out-of-range notes and keeps distance symmetric', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 1dd 2 3 4 |||')
    const value = evaluateHarmonicaPiece(score)[0]!
    expect(value.outOfRange).toBeGreaterThan(0)
    expect(pieceRecommendationColor(value, 0)).toBe('#dedede')
  })
  it('strongly penalizes distance and favors downward transposition', () => {
    const value = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 4 |||'))[0]!
    const hue = (shift: number) => Number(pieceRecommendationColor(value, shift).match(/hsl\(([^ ]+)/)![1])
    expect(hue(-1)).toBeLessThan(hue(0))
    expect(hue(-6)).toBeLessThan(hue(-1))
    expect(hue(1)).toBeLessThan(hue(-1))
  })
  it('returns unavailable for scores without pitched melody', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 0 0 0 0 |||')
    expect(evaluateHarmonicaPiece(score).every(value => value === undefined)).toBe(true)
  })
})
