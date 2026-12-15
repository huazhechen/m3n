import { describe, expect, it } from 'vitest'
import { chooseScoreEndingWidth, fitScoreEndingWidth, inheritedScoreEndingWidth } from './layout/last-line-width.js'
import { scoreEndingWhitespace, scoreSpacingRows, type ScoreSpacingRow } from './layout/quality.js'
const comfort = { reference: 16, tight: 8 }
const row = (gap: number, width = 1000, count = 8): ScoreSpacingRow => ({ ending: true, gap, gaps: Array<number>(count).fill(gap), width, available: 1000 })

describe('section-ending justification by actual cost', () => {
  it('can fill at twice the preceding gap when it restores comfortable spacing', () => {
    const full = row(20), short = row(10, 700)
    expect(chooseScoreEndingWidth(short, full, [row(10), row(10)], comfort)).toBe(full)
  })
  it('retains a tiny tail when filling would create extreme musical spacing', () => {
    const full = row(120), short = row(20, 200)
    expect(chooseScoreEndingWidth(short, full, [row(20)], comfort)).toBe(short)
  })
  it('balances alignment and actual spacing for the same 70 percent occupancy', () => {
    const short = row(16, 700), preceding = [row(16), row(16)]
    expect(chooseScoreEndingWidth(short, row(22), preceding, comfort).width).toBe(1000)
    expect(chooseScoreEndingWidth(short, row(96), preceding, comfort)).toBe(short)
  })
  it('fills moderately loose tails but leaves unavoidable extreme tails short', () => {
    for (const scale of [1, 1.125]) for (const count of [1, 3, 7, 15, 31]) {
      const band = { reference: 16 * scale, tight: 8 * scale, minimum: 16 * scale, maximum: 24 * scale }
      for (const inherited of [16, 20, 24]) {
        const preceding = Array.from({ length: count }, () => ({ ...row(inherited * scale), ending: false }))
        const short = row(inherited * scale, 250)
        const moderate = row(36 * scale), extreme = row(192 * scale)
        expect(chooseScoreEndingWidth(short, moderate, preceding, band)).toBe(moderate)
        expect(chooseScoreEndingWidth(short, extreme, preceding, band)).toBe(short)
      }
    }
  })
  it('gives sparse and dense rows equal cost weight and preserves scale invariance', () => {
    const sparse = scoreSpacingRows([row(8, 1000, 2), row(24, 700, 30)], comfort)
    const dense = scoreSpacingRows([row(8, 1000, 30), row(24, 700, 2)], comfort)
    expect(sparse.spacingCost).toBeCloseTo(dense.spacingCost)
    expect(sparse.spacingCrampedCost).toBeCloseTo(4 / Math.SQRT2)
    expect(sparse.endingWhitespaceCost).toBeCloseTo(1 / 2)
    const rows = [row(12), row(24, 700)]
    expect(scoreSpacingRows([...rows, ...rows], comfort).spacingCost).toBeCloseTo(scoreSpacingRows(rows, comfort).spacingCost)
    const scaled = rows.map(r => ({ ...r, gap: r.gap! * .65, gaps: r.gaps.map(g => g * .65), width: r.width * .65, available: r.available * .65 }))
    expect(scoreSpacingRows(scaled, { reference: 10.4, tight: 5.2 }).spacingCost).toBeCloseTo(scoreSpacingRows(rows, comfort).spacingCost)
  })
  it('does not dilute one ending by adding ordinary full rows', () => {
    const tail = row(20, 700)
    const ordinary = { ...row(20), ending: false }
    const short = scoreSpacingRows([ordinary, tail], comfort)
    const long = scoreSpacingRows([...Array<ScoreSpacingRow>(100).fill(ordinary), tail], comfort)
    expect(short.endingWhitespaceCost).toBeCloseTo(1)
    expect(long.endingWhitespaceCost).toBeCloseTo(1)
  })
  it('charges a fixed alignment preference without an artificial preferred whitespace ratio', () => {
    expect(scoreEndingWhitespace(1000, 1000)).toBe(0)
    for (const width of [10, 300, 500, 700, 990]) expect(scoreEndingWhitespace(width, 1000)).toBe(1)
  })
  it('matches the section mean using exact adapter measurements within hard bounds', () => {
    const measure = (width: number): ScoreSpacingRow => ({ gap: width * width / 10000, gaps: [width * width / 10000], width, available: 1000 })
    const wideBand = { ...comfort, minimum: 16, maximum: 48 }
    const fitted = fitScoreEndingWidth(100, 200, measure(1000), [row(16), row(48)], measure, wideBand)
    expect(fitted.gap).toBeCloseTo(32, 10)
    expect(fitted.width).toBeCloseTo(Math.sqrt(320000), 8)
    expect(fitScoreEndingWidth(100, 200, measure(1000), [row(120)], measure, { ...comfort, maximum: 120 }).width).toBe(1000)
    expect(fitScoreEndingWidth(800, 800, measure(1000), [row(16)], measure, comfort).width).toBe(800)
  })
  it('caps an abnormally loose reference at the comfort maximum', () => {
    const measure = (width: number): ScoreSpacingRow => ({ gap: width / 10, gaps: [width / 10], width, available: 1000 })
    expect(fitScoreEndingWidth(100, 900, measure(1000), [row(400)], measure, comfort).gap).toBeCloseTo(24, 10)
  })
  it('prefers alignment on exact ties and leaves rigid tails at their actual extent', () => {
    const full = row(20), short = row(20)
    expect(chooseScoreEndingWidth(short, full, [], comfort)).toBe(full)
    const rigid = { gap: undefined, gaps: [], width: 1000, available: 1000 }
    const rigidShort = { ...rigid, width: 100 }
    expect(chooseScoreEndingWidth(rigidShort, rigid, [], comfort)).toBe(rigidShort)
  })
  it('keeps inherited candidates inside hard minima and available width', () => {
    expect(inheritedScoreEndingWidth(100, 400, 1000)).toBe(400)
    expect(inheritedScoreEndingWidth(650, 500, 1000)).toBe(650)
    expect(inheritedScoreEndingWidth(1100, 1200, 1000)).toBe(1100)
    expect(inheritedScoreEndingWidth(100, 1200, 1000)).toBe(1000)
  })
})
