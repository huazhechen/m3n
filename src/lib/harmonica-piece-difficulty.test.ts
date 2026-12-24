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
  it('charges only for slide changes, including release', () => {
    const evaluate = (notes: string) => evaluateHarmonicaPiece(parseM3NDocument(`{key=C} {60qpm} {4/4}\nN: ${notes} |||`))[0]!
    expect(evaluate('2# 2# 2# 2#').score).toBe(0)
    expect(evaluate('2 2 2 2').score).toBe(0)
    expect(evaluate('2= 2# 2= 2#').score).toBeCloseTo(1)
    expect(evaluate('2# 2= 2# 2=').score).toBeCloseTo(1)
  })
  it('finds peaks between fixed blocks and rewards recovery between bursts', () => {
    const evaluate = (notes: string[]) => {
      const bars = notes.map((note, i) => i && i % 4 === 0 ? `| ${note}` : note).join(' ')
      return evaluateHarmonicaPiece(parseM3NDocument(`{key=C} {60qpm} {4/4}\nN: ${bars} |||`))[0]!
    }
    const steady = Array<string>(48).fill('2')
    const burst = ['2#', '2=', '2#', '2=', '2#', '2=', '2#', '2=']
    const lead = ['2', '2', '2', '2']
    const together = evaluate([...lead, ...burst, ...burst, ...steady])
    const separated = evaluate([...lead, ...burst, ...steady, ...burst])
    expect(together.movement).toBeCloseTo(16 / 67)
    expect(separated.movement).toBeCloseTo(together.movement)
    expect(separated.peakPhrase).toBe(1)
    expect(together.peakPassage).toBe(.5)
    expect(separated.peakPassage).toBe(.25)
    expect(together.score).toBeCloseTo(16 / 67 * .3 + .3 + .5 * .4)
    expect(together.score).toBeGreaterThan(separated.score)
  })
  it('breaks windows at rests and discounts isolated switches', () => {
    const score = parseM3NDocument('{key=C} {60qpm} {4/4}\nN: 2 2# 0 0 | 2 2 2 2 |||')
    const value = evaluateHarmonicaPiece(score)[0]!
    expect(value.movement).toBe(.25)
    expect(value.peakPhrase).toBe((1 + 7 * .25) / 8)
    expect(value.peakPassage).toBe((1 + 31 * .25) / 32)
  })
  it('fits every key in the lowest playable octave without folding individual notes', () => {
    const low = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1dd 3dd 5d 7d |||'))
    const high = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1e 3e 5ee 7ee |||'))
    for (let target = 0; target < 12; target++) {
      const octaveOffset = target > 6 ? 3 : 2
      expect(low[target]).toMatchObject({ outOfRange: 0, octaveOffset })
      expect(high[target]).toEqual({ ...low[target], octaveOffset: octaveOffset - 3 })
    }
  })
  it('checks the top of the instrument after fitting the lowest note', () => {
    const values = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 1eee |||'))
    expect(values[1]!.outOfRange).toBe(0)
    expect(values[2]!.outOfRange).toBe(0)
    expect(values[3]!.outOfRange).toBe(1)
  })
  it('marks out-of-range notes', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 1dd 2 3 4e |||')
    const value = evaluateHarmonicaPiece(score)[0]!
    expect(value.outOfRange).toBeGreaterThan(0)
    expect(pieceRecommendationColor(value, 0, Infinity)).toBe('#dedede')
  })
  it('favors nearby and downward shifts among equally playable keys', () => {
    const value = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 4 |||'))[0]!
    const hue = (shift: number) => Number(pieceRecommendationColor(value, shift, value.score).match(/hsl\(([^ ]+)/)![1])
    expect(hue(-1)).toBeLessThan(hue(0))
    expect(hue(-2)).toBeGreaterThan(90)
    for (const sign of [-1, 1]) {
      for (let i = 1; i < 4; i++) {
        const previous = hue(sign * (i - 1)) - hue(sign * i)
        expect(hue(sign * i) - hue(sign * (i + 1))).toBeCloseTo(2 * previous)
      }
      expect(hue(sign * 4)).toBeLessThan(60)
      expect(hue(sign * 5)).toBe(0)
    }
    expect(hue(6)).toBe(0)
    expect(hue(1)).toBeLessThan(hue(-1))
  })
  it('keeps a difficult original key out of green and favors easier nearby keys', () => {
    const value = evaluateHarmonicaPiece(parseM3NDocument('{key=C} {4/4}\nN: 1 2 3 4 |||'))[0]!
    const hue = (score: number, shift: number, easiest: number) =>
      parseFloat(pieceRecommendationColor({ ...value, score }, shift, easiest).slice(4))
    expect(hue(8, 0, 6)).toBeLessThan(60)
    expect(hue(6, 2, 6)).toBeGreaterThan(hue(7, 0, 6))
    expect(hue(16, 0, 12)).toBeCloseTo(hue(8, 0, 6))
    expect(hue(0, 0, 0)).toBe(120)
    expect(hue(.01, 0, 0)).toBeGreaterThan(110)
  })
  it('returns unavailable for scores without pitched melody', () => {
    const score = parseM3NDocument('{key=C} {4/4}\nN: 0 0 0 0 |||')
    expect(evaluateHarmonicaPiece(score).every(value => value === undefined)).toBe(true)
  })
})
