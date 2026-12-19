// @vitest-environment jsdom
import { analyzeM3N } from '@m3n/notation'
import { scorePageCost } from '@m3n/numbered-notation/layout-quality'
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

it.each([false, true])('retains complete engraving with section, direction and tempo under a width budget (standalone=%s)', async standalone => {
  const source = '{4/4} {60qpm}\n' + Array.from({ length: 12 }, (_, index) =>
    (index % 4 === 0 ? `===Section ${index / 4}${standalone ? '{br}' : ''}\n` : '')
    + `N: ${index % 5 === 0 ? '{text="Calm"} ' : ''}${index === 5 ? '{90qpm} ' : ''}`
    + (index % 2 ? '1d (3 5) 7ee 0' : '([123:2]) 4 5 6') + ' ||{br}\n---\n').join('')
  const score = analyzeM3N(source).score
  const width = standalone ? 534 : 648
  const reference = await prepareStaffScore(score, { width })
  const expected = reference.measurementInfo(), painted = reference(true).map(svg => svg.outerHTML)
  expect(expected.rows).toBeGreaterThanOrEqual(8)
  const actual = await prepareStaffScore(score, { width })
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount))
  expect(withScoreWidthCandidatePolicy({ widthBound: { width: width + 6, quality } }, () => actual.measurementInfo())).toEqual(expected)
  expect(actual(true).map(svg => svg.outerHTML)).toEqual(painted)
})
