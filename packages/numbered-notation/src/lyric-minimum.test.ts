import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { projectNativeScore } from './native-model.js'
import { measureNativeHorizontal, nativeHorizontalSpacing, placeNativeHorizontal } from './native-horizontal.js'
import { nativeLyricInk } from './native-lyrics.js'
import type { TextMeasurer } from './native-measure.js'
import { layoutNativeScore, measureNativeLayout, materializeNativeMeasurement, NativeLayoutTask } from './native-layout.js'
import { nativeLayoutQuality } from './native-quality.js'
import { renderNativePages } from './native-svg.js'
import { selectScoreSpacingTrial } from './layout/spacing-trials.js'
import { withScoreWidthCandidatePolicy } from './layout/width-candidate-policy.js'
import { scoreReadingLayout } from './layout/policy.js'
import { scorePageCost } from './layout/quality.js'

const explicitTiers = [{ noteGap: 6, lyricGap: 2 }, { noteGap: 18, lyricGap: 4 }]
const measurer: TextMeasurer = { measureText(text, style) {
  const w = text.length * style.fontSize
  return { w, h: style.fontSize, baseline: style.fontSize * .8, inkLeft: 0, inkRight: w, inkTop: 0, inkBottom: style.fontSize }
} }
const source = '{4/4}\nN: 1 0 2 3 | 4 0 5 6 |||\nL1: Morning evening sunshine moonlight morning evening\nL2: (Morning) (evening) (sunshine) (moonlight) (morning) (evening)'

it.each([{ noteGap: 6, lyricGap: 0 }, ...explicitTiers])('reserves the tier lyric floor across rests, bars and verses, tier=%j', tier => {
  const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: measurer })
  // Final engraving uses canonical tight music spacing, independently of the
  // tier that proposed the partition. The lyric floor remains a hard limit.
  const options = { minimumNoteGap: 6, minimumLyricGap: tier.lyricGap }
  measureNativeHorizontal(projection.measures, options)
  const width = nativeHorizontalSpacing(projection.measures, options).minimumWidth
  placeNativeHorizontal(projection.measures, options, 0, width)
  for (const row of [0, 1]) {
    const glyphs = projection.glyphs.filter(g => g.lyrics.has(row))
    const gaps = glyphs.slice(1).map((g, index) => {
      const prior = glyphs[index]!
      return g.x + nativeLyricInk(g.lyrics.get(row)!, measurer).left
        - prior.x - nativeLyricInk(prior.lyrics.get(row)!, measurer).right
    })
    expect(gaps.every(gap => gap >= tier.lyricGap - 1e-7)).toBe(true)
  }
})

it.each(explicitTiers)('retains the tier lyric floor when a partition is completed, tier=%j', tier => {
  const score = parseM3NDocument('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: 春风花开春风花开')
  const layout = layoutNativeScore(score, { width: 640, pageMargin: 0, paged: true, textMeasurer: measurer,
    spacingTiers: [tier] })
  expect(layout.options.minimumNoteGap).toBe(6)
  expect(layout.options.minimumLyricGap).toBe(tier.lyricGap)
})

it.each([[false, false], [true, false], [false, true], [true, true]])('compares complete music/lyric tiers through materialization, paged=%s compact=%s', (paged, compact) => withScoreWidthCandidatePolicy(scoreReadingLayout(compact), () => {
  const score = parseM3NDocument('{4/4}\nN: ' + '1 2 3 4 | '.repeat(20) + '\nL: ' + '春 天 花 开 '.repeat(20))
  const spacingTiers = explicitTiers
  const options = { width: 600, pageMargin: 0, paged, textMeasurer: measurer }
  const candidates = spacingTiers.map(tier => layoutNativeScore(score, { ...options, lineBreakMinimumNoteGap: tier.noteGap, minimumLyricGap: tier.lyricGap }))
  const expected = selectScoreSpacingTrial(candidates, layout => ({ pages: paged ? layout.pages.length : 1,
    cost: nativeLayoutQuality(layout).totalCost, spacing: layout.breakSpacing! }))!.trial
  const timings: Record<string, number> = {}
  const actual = layoutNativeScore(score, { ...options, spacingTiers, layoutTask: new NativeLayoutTask() }, timings)
  const original = layoutNativeScore(score, { ...options, spacingTiers, neighboringRows: false })
  const cost = (layout: typeof actual) => nativeLayoutQuality(layout).totalCost + (paged ? scorePageCost(layout.pages.length) : 0)
  expect(cost(actual)).toBeLessThanOrEqual(cost(original) + 1e-12)
  if (paged) expect(timings.numericRowCacheHits).toBeGreaterThan(0)
  else expect(timings.completedLayoutTrials).toBeLessThan(timings.lineBreakProposals!)
  expect(actual.options.minimumLyricGap).toBe(expected.options.minimumLyricGap)
  expect(nativeLayoutQuality(actual)).toEqual(nativeLayoutQuality(expected))
  expect(renderNativePages(actual)).toEqual(renderNativePages(expected))
  if (paged) {
    const measured = measureNativeLayout(score, { ...options, spacingTiers, layoutTask: new NativeLayoutTask() })
    const restored = materializeNativeMeasurement(score, { ...options, spacingTiers }, measured)
    expect(restored.options.minimumLyricGap).toBe(expected.options.minimumLyricGap)
    expect(renderNativePages(restored)).toEqual(renderNativePages(expected))
  }
}))
