// @vitest-environment jsdom
import { analyzeM3N } from '@m3n/notation'
import { scorePageCost } from '@m3n/numbered-notation/layout-quality'
import * as bounds from '@m3n/numbered-notation/layout'
import { withScoreWidthCandidatePolicy } from '@m3n/numbered-notation/layout'
import { expect, it, vi } from 'vitest'
import { prepareStaffScore } from './staff-score.js'
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
vi.mock('./svg-text.js', () => ({ resolveStaffText: () => {} }))

it.each([['123', 534], ['1e2e3e', 648], ['1d2d3d', 534], ['000', 648]] as const)('retains exact tuplets under combined page and cost proofs (%s, %i)', async (notes, width) => {
  const score = analyzeM3N('{4/4}\nN: ' + (`([${notes}:2]) `.repeat(4) + '||{br} ').repeat(8)).score
  score.equalMeasures = true
  const reference = await prepareStaffScore(score, { width })
  const expected = reference.measurementInfo(), painted = reference(true).map(svg => svg.outerHTML)
  expect(expected.rows).toBeGreaterThanOrEqual(8)
  const lower = reference.prepareMeasurement().lowerBound
  expect(lower).toBeLessThanOrEqual(expected.quality.totalCost + scorePageCost(expected.pageCount) + 1e-8)
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount))
  const actual = await prepareStaffScore(score, { width })
  expect(withScoreWidthCandidatePolicy({ widthBound: { width: width + 6, quality } }, () => actual.measurementInfo())).toEqual(expected)
  expect(actual(true).map(svg => svg.outerHTML)).toEqual(painted)
})

it('aligns semantic envelopes with the positioned staff origin when combining proofs', async () => {
  const score = analyzeM3N('{4/4}\nN: ' + Array.from({ length: 12 }, () => '([123:2]) ([345:2]) ([567:2]) 1e ||{br}').join(' ')).score
  const reference = await prepareStaffScore(score, { width: 564 })
  const expected = reference.measurementInfo()
  expect(expected.rows).toBeGreaterThanOrEqual(8)
  const ceiling = vi.spyOn(bounds, 'scoreWidthCandidatePageCeiling').mockReturnValue(12)
  const original = bounds.scoreCorePagePlanCanWin
  const origins: number[][] = []
  const spy = vi.spyOn(bounds, 'scoreCorePagePlanCanWin').mockImplementation((sources, options) => {
    for (let index = 0; index < sources.length; index++) {
      const source = sources[index]!, extraSource = options.additionalBounds?.[index]
      if (!extraSource) continue
      const primary = typeof source === 'function' ? source() : source
      const extra = typeof extraSource === 'function' ? extraSource() : extraSource
      if (!primary.core || !extra.core) continue
      origins.push([extra.core.top - (extra.baseline ?? 0), primary.core.top - (primary.baseline ?? 0),
        extra.core.bottom - (extra.baseline ?? 0), primary.core.bottom - (primary.baseline ?? 0)])
    }
    return original(sources, options)
  })
  try {
    const actual = await prepareStaffScore(score, { width: 564 })
    const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount))
    expect(withScoreWidthCandidatePolicy({ widthBound: { width: 570, quality } }, () => actual.measurementInfo())).toEqual(expected)
    expect(origins.length).toBeGreaterThan(0)
    for (const [extraTop, top, extraBottom, bottom] of origins) {
      expect(extraTop).toBeGreaterThanOrEqual(top! - 1e-8)
      expect(extraBottom).toBeLessThanOrEqual(bottom! + 1e-8)
      expect((extraTop! + extraBottom!) / 2).toBeCloseTo((top! + bottom!) / 2, 8)
    }
  } finally { spy.mockRestore(); ceiling.mockRestore() }
})

it.each([false, true])('retains complete engraving with section, direction and outer tempo proofs (standalone=%s)', async standalone => {
  const source = '{4/4} {60qpm}\n' + Array.from({ length: 12 }, (_, index) =>
    (index % 4 === 0 ? `===Section ${index / 4}${standalone ? '{br}' : ''}\n` : '')
    + `N: ${index % 5 === 0 ? '{text="Calm"} ' : ''}${index === 5 ? '{90qpm} ' : ''}`
    + (index % 2 ? '1d (3 5) 7ee 0' : '([123:2]) 4 5 6') + ' ||{br}\n---\n').join('')
  const score = analyzeM3N(source).score
  const width = standalone ? 534 : 648
  const reference = await prepareStaffScore(score, { width })
  const expected = reference.measurementInfo(), painted = reference(true).map(svg => svg.outerHTML)
  const ceiling = vi.spyOn(bounds, 'scoreWidthCandidatePageCeiling').mockReturnValue(12)
  expect(expected.rows).toBeGreaterThanOrEqual(8)
  const proof = vi.spyOn(bounds, 'scoreCorePagePlanCanWin')
  try {
    const actual = await prepareStaffScore(score, { width })
    const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount))
    expect(withScoreWidthCandidatePolicy({ widthBound: { width: width + 6, quality } }, () => actual.measurementInfo())).toEqual(expected)
    expect(actual(true).map(svg => svg.outerHTML)).toEqual(painted)
    expect(proof).toHaveBeenCalled()
  } finally { proof.mockRestore(); ceiling.mockRestore() }
})
