import { expect, it } from 'vitest'
import { fitNaturalScoreRow, chooseScoreEndingWidth, fitScoreEndingWidth, selectScoreEndingWidth } from './last-line-width.js'

it('selects the same ending as complete inversion, including rigid tails and near ties', () => {
  const comfort = { reference: 18, tight: 6, minimum: 12, maximum: 24 }
  for (const gap of [10, 12, 16, 24, 24 + 1e-13, 30]) for (const count of [0, 1, 7]) {
    const preceding = Array.from({ length: count }, () => ({ width: 100, available: 100, gap, gaps: [gap] }))
    for (const slope of [0, .12, .24, .24 + 1e-15, .34, .8, 1.2]) {
      const measure = (width: number) => ({ width, available: 100, gap: slope ? width * slope : undefined,
        gaps: slope ? [width * slope] : [] })
      const full = measure(100)
      const short = fitScoreEndingWidth(10, 80, full, preceding, measure, comfort)
      const expected = chooseScoreEndingWidth(short, full, preceding, comfort)
      expect(selectScoreEndingWidth(10, 80, full, preceding, measure, comfort)).toEqual(expected)
      const finalMeasure = (width: number) => {
        expect(width).toBe(short.width)
        return measure(width)
      }
      expect(selectScoreEndingWidth(10, 80, full, preceding, finalMeasure, comfort, width => measure(width).gap))
        .toEqual(expected)
    }
  }
})

it('limits the widest rhythmic interval, keeping full rows and hard clearances', () => {
  const comfort = { reference: 16, tight: 8 }
  const measure = (width: number) => ({ width, available: 200, gaps: [25, width / 4, width / 8] })
  expect(fitNaturalScoreRow(40, measure(200), measure, comfort).width).toBeCloseTo(80)
  const dense = { width: 200, available: 200, gaps: [12, 18] }
  expect(fitNaturalScoreRow(40, dense, measure, comfort)).toBe(dense)
  const rigid = (width: number) => ({ width, available: 200, gaps: [] })
  expect(fitNaturalScoreRow(40, rigid(200), rigid, comfort).width).toBe(40)
})

it.each([149.99, 150, 150.01])('justifies examples from 75%% natural width inclusive (%s)', natural => {
  const measure = (width: number) => ({ width, available: 200, gaps: [width * 20 / natural] })
  const row = fitNaturalScoreRow(40, measure(200), measure, { reference: 16, tight: 8 })
  expect(row.width).toBeCloseTo(natural >= 150 ? 200 : natural, 8)
})
