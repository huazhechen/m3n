import { expect, it } from 'vitest'
import type { ScorePageBlock } from './geometry.js'
import { prepareScorePagination } from './pagination.js'
import { scoreHeaderGap, scoreVerticalSpacing } from './policy.js'
import { singlePageProof } from './single-page-neighbors.js'

const vertical = scoreVerticalSpacing()
const gap = vertical.minimum
const options = { vertical, gap, margin: 0, headerGapRatio: 2 / 3 }
const header = { height: 10, ink: [{ left: 0, right: 100, top: 0, bottom: 10 }] }
const row = (): ScorePageBlock => ({
  resolvedInk: true, height: 10, core: { top: 0, bottom: 10 },
  ink: [{ left: 0, right: 100, top: 0, bottom: 10 }],
})

it('charges only known links and keeps the full denominator for unresolved endings', () => {
  const proof = singlePageProof(3, {
    gap, available: 54, instrumentalSpacing: vertical, headerRows: 1,
    row: (_, end) => ({ ...row(), resolvedInk: end !== 3 }),
  })
  const ends = [1, 2, 3]
  expect(proof.fits(ends, 1, 1.4)).toBe(false)
  expect(proof.fits(ends, 1, 1.5)).toBe(true)
  proof.resolve(ends, 2, row())
  expect(proof.fits(ends, 1, 1.5)).toBe(false)
  expect(proof.fits(ends, 1, 2)).toBe(true)
})

it('applies the same elastic section rules to cached and deferred geometry before rejecting a loss', () => {
  const inline = { ...row(), coreGapBefore: 36 }
  const settings = { ...options, pageHeight: header.height + scoreHeaderGap(gap) + 32, pageCeiling: 1 }
  for (const last of [inline, () => inline]) {
    const fit = prepareScorePagination([header, row(), last], { immutableBlocks: true })
    const result = fit(settings)
    expect(result.heights).toHaveLength(1)
    expect(fit({ ...settings, visualBudget: result.verticalCost })).toEqual(result)
    expect(() => fit({ ...settings, visualBudget: .5 })).toThrow(/净空/)
  }
})

it('preserves exact ties with shifted axes, lyrics, attachment clearances and nonadjacent collisions', () => {
  let seed = 73
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let sample = 0; sample < 80; sample++) {
    const rows = Array.from({ length: 3 + sample % 7 }, (_, i) => {
      const baseline = random() * 20
      const top = baseline - 5, bottom = baseline + 5
      const ink = [{ left: 0, right: 100, top, bottom }]
      if (i % 3 === 0) ink.push({ left: 10, right: 20, top, bottom: bottom + 35 })
      if (i % 3 === 1) ink[0]!.left = 50
      if (i % 3 === 2) ink.push({ left: 10, right: 20, top: top - 25, bottom })
      const edgeInk = [{ left: 60, right: 80, top: top - random() * 4, bottom, gap: random() * 15 }]
      return { ...row(), baseline, core: { top, bottom }, ink, edgeInk, lyricLayers: random() * 3 }
    })
    const fit = prepareScorePagination([header, ...rows], { immutableBlocks: true })
    const settings = { ...options, pageHeight: rows.length * 33 + 70 }
    const exact = fit(settings)
    expect(exact.heights).toHaveLength(1)
    expect(fit({ ...settings, visualBudget: exact.verticalCost })).toEqual(exact)
  }
})
