import { WidthSearchPruned } from './layout/width-search-error.js'
import { parseM3NDocument } from '@m3n/notation'
import * as neighbors from './layout/single-page-neighbors.js'
import { expect, it, vi } from 'vitest'
import { scorePageCost } from './layout/quality.js'
import { scoreDisplaySpacing, scoreReadingLayout } from './layout/policy.js'
import { withScoreWidthCandidatePolicy } from './layout/width-candidate-policy.js'
import { layoutNativeScore, measureNativeLayout, NativeLayoutTask, prepareNativeMeasurement } from './native-layout.js'
import { NumberedTextMeasurementCache } from './native-measure.js'
import { nativeLayoutQuality } from './native-quality.js'
import { renderNativePages } from './native-svg.js'

const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(24) + '\nL: ' + '春 天 花 开 '.repeat(24)
const options = { width: 564, paged: true, pageMargin: 0 }

it('compares every continuous tier without paper cost at the comfortable core gap', () => {
  const document = parseM3NDocument(source)
  const continuousOptions = { ...options, paged: false, ...scoreDisplaySpacing('numbered', false) }
  const continuous = layoutNativeScore(document, continuousOptions)
  for (const lineBreakMinimumNoteGap of [6, 12, 18]) {
    const candidate = layoutNativeScore(document, { ...continuousOptions, lineBreakMinimumNoteGap })
    expect(nativeLayoutQuality(continuous).totalCost).toBeLessThanOrEqual(nativeLayoutQuality(candidate).totalCost + 1e-12)
  }
  expect(continuous.pages).toHaveLength(1)
  expect(continuous.pages[0]!.coreGap).toBe(24)
  expect(scoreDisplaySpacing('numbered', true)).toEqual({})
})

it('completes interleaved exact width plans with independent geometry and safe lower costs', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(24) + '\nL: ' + '春 天 花 开 '.repeat(24)), layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const plans = [528, 606, 624, 720].map(width => ({ width,
    plan: prepareNativeMeasurement(document, { ...options, width, layoutTask, textMeasurementCache }) }))
  try {
    for (const { width, plan } of plans.reverse()) {
      const lower = plan.lowerBound()
      const expected = measureNativeLayout(document, { ...options, width })
      const actual = plan.complete()
      expect(actual.quality).toEqual(expected.quality)
      expect(actual.pageCount).toBe(expected.pageCount)
      expect(actual.systemCount).toBe(expected.systemCount)
      expect(lower).toBeLessThanOrEqual(actual.quality.totalCost + scorePageCost(actual.pageCount) + 1e-8)
      expect(actual.pagination({ pageHeight: 1000, margin: actual.margin, gap: 18, maxGap: 30 }))
        .toEqual(expected.pagination({ pageHeight: 1000, margin: expected.margin, gap: 18, maxGap: 30 }))
    }
  } finally { for (const { plan } of plans) plan.dispose() }
})

it.each([1, 2, 4, 8])('compares complete paper and spacing costs at weight %s and preserves the selected geometry', pageCostWeight => withScoreWidthCandidatePolicy({ pageCostWeight }, () => {
  const document = parseM3NDocument(source), before = structuredClone(document)
  const fixed = [6, 12, 18].map(minimumNoteGap => layoutNativeScore(document,
    {...options, lineBreakMinimumNoteGap: minimumNoteGap}))
  const timings: Record<string, number> = {}
  const automatic = layoutNativeScore(document, options, timings)
  expect(timings.lineBreakTrials).toBe(3)
  expect(timings.projectionBuilds).toBe(1)
  expect(timings.projectionReuses).toBeGreaterThanOrEqual(1)
  expect(timings.relationPlanReuses).toBeGreaterThanOrEqual(1)
  for (const candidate of fixed) {
    expect(nativeLayoutQuality(automatic).totalCost + scorePageCost(automatic.pages.length))
      .toBeLessThanOrEqual(nativeLayoutQuality(candidate).totalCost + scorePageCost(candidate.pages.length))
  }
  const selected = fixed.find(candidate => candidate.breakSpacing === automatic.breakSpacing)!
  expect(renderNativePages(automatic)).toEqual(renderNativePages(selected))
  expect(document).toEqual(before)
}))

it('optimizes each canvas independently within an explicit tier', () => {
  const document = parseM3NDocument(source)
  const explicit = { ...options, lineBreakMinimumNoteGap: 12 }
  const paged = layoutNativeScore(document, explicit)
  const continuous = layoutNativeScore(document, { ...explicit, paged: false })
  const horizontal = (layout: typeof paged) => {
    const quality = nativeLayoutQuality(layout)
    return quality.spacingCost + quality.overflowCost
  }
  expect(horizontal(continuous)).toBeLessThanOrEqual(horizontal(paged) + 1e-12)
  expect(nativeLayoutQuality(continuous).bottomWhitespaceCost).toBe(0)
  expect(continuous.pages).toHaveLength(1)
})

it('keeps a fixed partition’s horizontal geometry identical in paged and continuous display', () => {
  const document = parseM3NDocument(source)
  const explicit = { ...options, lineBreakMinimumNoteGap: 12, neighboringRows: false }
  const paged = layoutNativeScore(document, explicit)
  const continuous = layoutNativeScore(document, { ...explicit, paged: false })
  expect(continuous.options.minimumNoteGap).toBe(paged.options.minimumNoteGap)
  expect(continuous.systems.map(system => system.measures.map(measure => measure.index)))
    .toEqual(paged.systems.map(system => system.measures.map(measure => measure.index)))
  expect(continuous.projection.glyphs.map(glyph => glyph.x)).toEqual(paged.projection.glyphs.map(glyph => glyph.x))
  const spacious = layoutNativeScore(document, { ...explicit, coreGap: 160 })
  expect(spacious.options.minimumNoteGap).toBe(paged.options.minimumNoteGap)
  expect(spacious.systems.map(system => system.measures.map(measure => measure.index)))
    .toEqual(paged.systems.map(system => system.measures.map(measure => measure.index)))
  const timings: Record<string, number> = {}
  layoutNativeScore(document, { ...options, minimumNoteGap: 16 }, timings)
  expect(timings.layoutTrials).toBeGreaterThanOrEqual(1)
})

const pageBoundarySource = "{4/4}\nN: " + '1 2 3 4 | '.repeat(48) + '\nL: ' + '春 天 花 开 '.repeat(48)

it('accepts a second page only in comfortable mode at the page-cost boundary', () => {
  const document = parseM3NDocument(pageBoundarySource)
  for (const compact of [false, true]) {
    const policy = scoreReadingLayout(compact)
    const layout = withScoreWidthCandidatePolicy(policy, () => layoutNativeScore(document,
      { ...options, width: 398, spacingTiers: policy.spacingTiers.numbered }))
    expect(layout.pages).toHaveLength(compact ? 1 : 2)
  }
})

it.each([false, true])('keeps the tight tier when the loose spacing benefit cannot offset an extra page, compact=%s', compact => withScoreWidthCandidatePolicy(scoreReadingLayout(compact), () => {
  const document = parseM3NDocument(pageBoundarySource)
  const settings = { ...options, width: 448 }
  const tight = layoutNativeScore(document, { ...settings, lineBreakMinimumNoteGap: 6 })
  const loose = layoutNativeScore(document, { ...settings, lineBreakMinimumNoteGap: 18 })
  expect(tight.pages.length).toBeLessThan(loose.pages.length)
  const automatic = layoutNativeScore(document, settings)
  expect(automatic.breakSpacing).toBe(6)
  expect(renderNativePages(automatic)).toEqual(renderNativePages(tight))
}))

it('preserves the best of all three tiers on the one-page floor with joint spacing costs', () => {
  const document = parseM3NDocument('{4/4}\nN: ' + Array(6).fill('1 2 3 4 |').join(' '))
  const timings: Record<string, number> = {}
  const automatic = layoutNativeScore(document, { ...options, width: 720 }, timings)
  expect(automatic.pages).toHaveLength(1)
  expect(timings.lineBreakTrials).toBe(3)
  expect(timings.layoutTrials).toBeLessThanOrEqual(3)
  expect(timings.pageFloorTierPrunes ?? 0).toBe(0)
  for (const minimumNoteGap of [6, 12, 18]) {
    const fixed = layoutNativeScore(document, { ...options, width: 720, lineBreakMinimumNoteGap: minimumNoteGap })
    expect(nativeLayoutQuality(automatic).totalCost).toBeLessThanOrEqual(nativeLayoutQuality(fixed).totalCost + 1e-12)
    if (minimumNoteGap === automatic.breakSpacing) expect(renderNativePages(automatic)).toEqual(renderNativePages(fixed))
  }
})

it('returns complete exact geometry or rejects the entire width under a combined-score bound', () => {
  const document = parseM3NDocument(source)
  const baseline = layoutNativeScore(document, options)
  const quality = 1 / (1 + nativeLayoutQuality(baseline).totalCost + scorePageCost(baseline.pages.length))
  for (const bound of [{width:570,quality}, {width:528,quality:quality / 2}]) {
    const actual = withScoreWidthCandidatePolicy({widthBound:bound}, () => layoutNativeScore(document, options))
    expect(nativeLayoutQuality(actual)).toEqual(nativeLayoutQuality(baseline))
    expect(renderNativePages(actual)).toEqual(renderNativePages(baseline))
  }
  try {
    withScoreWidthCandidatePolicy({widthBound:{width:528,quality:1}}, () => layoutNativeScore(document, options))
    throw new Error('Expected certified rejection')
  } catch (error) {
    expect(error).toBeInstanceOf(WidthSearchPruned)
  }
})

it.each([true, false])('keeps a pickup and short ending with adjacent music, paged=%s', paged => {
  const music = '1 | ' + '2 3 4 5 | '.repeat(10) + '6 |||'
  const score = parseM3NDocument('{4/4}\nN: ' + music)
  const layout = layoutNativeScore(score, { ...options, paged })
  expect(layout.systems.length).toBeGreaterThan(1)
  expect(layout.systems.every(row => row.rhythmicGaps?.length)).toBe(true)
  const forced = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 | {br} 2 3 4 5 |||'), { ...options, paged })
  expect(forced.systems).toHaveLength(2)
  expect(forced.systems[0]!.rhythmicGaps).toEqual([])
  expect(nativeLayoutQuality(forced).spacingExpandedCost).toBeGreaterThan(0)
})

it('measures visible numbered lyric rows and skips placeholder cells', () => {
  const layers = (lyrics: string) => layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||\n' + lyrics), options)
    .verticalBlocks.find(block => block.core)!.lyricLayers!
  expect(layers('')).toBe(0)
  expect(layers('L: 春风花开')).toBeCloseTo(1)
  expect(layers('L: 春风%%')).toBeGreaterThan(0)
  expect(layers('L: 春风%%')).toBeLessThan(1)
})

it('expands neighboring breaks even when only the last seed in each tier schedules them', () => {
  const visit = vi.spyOn(neighbors, 'visitScoreNeighbors')
  try {
    const spacingTiers = scoreReadingLayout(true).spacingTiers.numbered
    measureNativeLayout(parseM3NDocument(source), { ...options, width: 424, spacingTiers })
    expect(visit).toHaveBeenCalledTimes(spacingTiers.length)
    expect(visit.mock.calls.some(([, seeds]) => seeds.length > 1)).toBe(true)
  } finally { visit.mockRestore() }
})
