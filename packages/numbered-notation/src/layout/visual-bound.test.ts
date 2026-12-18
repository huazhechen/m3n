import { expect, it } from 'vitest'
import type { ScorePageBlock } from './geometry.js'
import { prepareScorePagination } from './pagination.js'
import { scoreHeaderGap, scoreVerticalSpacing } from './policy.js'
import { scorePageCost } from './quality.js'
import { singlePageProof } from './single-page-neighbors.js'
import { twoPageVisualCanWin } from './visual-bound.js'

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

it('bounds links on both sides of a resolved row with directional ink', () => {
  const ends = [1, 2, 3]
  const available = 30 + 2 * gap
  const exact = row()
  const directional = { ...exact, resolvedInk: false, lowerBoundGeometry: {
    top: 0, bottom: 10, topInk: exact.ink!, bottomInk: exact.ink!,
  } }
  const proof = singlePageProof(3, {
    gap, available, instrumentalSpacing: vertical, headerRows: 1,
    row: (_, end) => end === 2 ? exact : directional,
  })
  const result = prepareScorePagination([header, exact, exact, exact], { immutableBlocks: true })({
    ...options, pageHeight: available + header.height + scoreHeaderGap(gap),
  })
  expect(result.heights).toHaveLength(1)
  expect(result.verticalCost).toBeGreaterThan(0)
  expect(proof.fits(ends, 0, result.verticalCost!)).toBe(true)
  expect(proof.fits(ends, 0, result.verticalCost! / 2)).toBe(false)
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
    const proof = singlePageProof(rows.length, {
      gap, available: settings.pageHeight - header.height - scoreHeaderGap(gap),
      lyricSpacing: vertical, headerRows: 1,
      row: (_, end) => {
        const full = rows[end - 1]!
        if ((end + sample) % 3 === 0) return full
        const subset = full.ink.slice(0, 1).map(piece => ({
          left: piece.left + 1, right: piece.right - 1, top: piece.top + 1, bottom: piece.bottom - 1,
        }))
        return { ...full, resolvedInk: false, lowerBoundGeometry: {
          top: subset[0]!.top, bottom: subset[0]!.bottom, topInk: subset, bottomInk: subset,
        } }
      },
    })
    expect(proof.fits(rows.map((_, i) => i + 1), 0, exact.verticalCost)).toBe(true)
  }
})

it('rejects a losing two-page trial while preserving the visual-only budget', () => {
  const fit = prepareScorePagination([header, ...Array.from({ length: 8 }, row)], { immutableBlocks: true })
  const settings = { ...options, pageHeight: 100 }
  const exact = fit(settings)
  expect(exact.heights).toHaveLength(2)
  expect(fit({ ...settings, visualBudget: 0 })).toEqual(exact)
  expect(() => fit({ ...settings, paginationBudget: scorePageCost(2) + .1 })).toThrow(/两页视觉净空/)
})

it('charges the shorter page at the gap imposed by the taller page', () => {
  const rows = Array.from({ length: 5 }, row)
  const pageHeight = 55
  const exact = prepareScorePagination(rows, { immutableBlocks: true })({ ...options, pageHeight })
  expect(exact.heights).toHaveLength(2)
  expect(twoPageVisualCanWin(rows, 0, 3, vertical, pageHeight, .75)).toBe(false)
  expect(twoPageVisualCanWin(rows, 0, 3, vertical, pageHeight, exact.verticalCost!)).toBe(true)
})

it("combines each cut's turn cost with its visual cost before rejecting a two-page trial", () => {
  const rows = Array.from({ length: 5 }, () => ({ ...row(), pageTurnBefore: .5 }))
  const pageHeight = 55
  const fit = prepareScorePagination(rows, { immutableBlocks: true })
  const exact = fit({ ...options, pageHeight })
  expect(exact.heights).toHaveLength(2)
  expect(exact.pageTurnCost).toBe(.5)
  expect(twoPageVisualCanWin(rows, 0, 3, vertical, pageHeight, exact.verticalCost!)).toBe(false)
  const budget = exact.verticalCost! + exact.pageTurnCost!
  expect(twoPageVisualCanWin(rows, 0, 3, vertical, pageHeight, budget)).toBe(true)
  expect(fit({ ...options, pageHeight, paginationBudget: scorePageCost(2) + budget + exact.bottomWhitespaceCost })).toEqual(exact)
})

it('preserves exact two-page winners with different cut positions and shifting headers', () => {
  let seed = 219
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  let twoPagePlans = 0
  for (let sample = 0; sample < 180; sample++) {
    const dynamicHeader = (n: number) => ({ height: 10 + n / 6, ink: [{ left: 0, right: 80, top: 0, bottom: 10 + n / 6 }] })
    const heading = { ...dynamicHeader(gap), atRowGap: dynamicHeader }
    const headers = sample % 3 === 0 ? [] : sample % 3 === 1 ? [heading] : [header, heading]
    const rows = Array.from({ length: 3 + sample % 10 }, (_, i): ScorePageBlock => {
      const baseline = random() * 12 - 6
      const height = 4 + random() * 12
      return { ...row(), baseline, core: { top: baseline, bottom: baseline + height },
        ink: [{ left: 0, right: 100, top: baseline, bottom: baseline + height },
          { left: i % 3 * 10, right: i % 3 * 10 + 15, top: baseline - random() * 25, bottom: baseline + height + random() * 20 }],
        edgeInk: [{ left: 50, right: 85, top: baseline, bottom: baseline + height, gap: random() * 20 }],
        lyricLayers: random() * 3, gapBefore: random() * 2, pageTurnBefore: sample % 3 === 0 ? undefined : i % 4 / 8 }
    })
    const settings = { ...options, margin: 5, pageHeight: rows.length * 20 + 35 }
    const fit = prepareScorePagination([...headers, ...rows.map(block => () => block)], { immutableBlocks: true })
    const exact = fit(settings)
    if (exact.heights.length !== 2) continue
    twoPagePlans++
    const paginationBudget = scorePageCost(2) + exact.verticalCost! + exact.bottomWhitespaceCost + exact.pageTurnCost!
    expect(fit({ ...settings, paginationBudget })).toEqual(exact)
  }
  expect(twoPagePlans).toBeGreaterThan(60)
})
