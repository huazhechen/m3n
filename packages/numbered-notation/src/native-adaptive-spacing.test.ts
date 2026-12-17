import { parseM3NDocument } from '@m3n/notation'
import * as pagination from './layout/pagination.js'
import { describe, expect, it, vi } from 'vitest'
import * as spacingTrials from './layout/spacing-trials.js'
import { ScoreBreakPlanCache, ScoreRowGeometryCache } from './layout/row-geometry-cache.js'
import { scoreVerticalSpacing } from './layout/policy.js'
import { layoutNativeScore, measureNativeLayout, repaginateNativeLayout } from './native-layout.js'
import { NativeNumberedNotationScore, PreparedNumberedNotationScore } from './native-score.js'
import { renderNativePages } from './native-svg.js'
import { nativeLayoutQuality } from './native-quality.js'
import * as neighbors from './layout/single-page-neighbors.js'

it('reuses detached resolved rows without changing numeric decisions', () => {
  const phrase = '1 2 3 4 | 1e 2e 3e 4e | (5 6 7 1e 2e 3e 4e 5e) | (1 2) (3 4) 5 6 | 1^ 0 0 5e | '
  const document = parseM3NDocument('{4/4}\nN: ' + phrase.repeat(11))
  const options = { width: 540, paged: true }, timings: Record<string, number> = {}
  const actual = measureNativeLayout(document, options, timings)
  const original = neighbors.singlePageProof
  const proof = vi.spyOn(neighbors, 'singlePageProof').mockImplementation((...args) => ({
    ...original(...args), resolvedBlocks: () => undefined,
  }))
  try {
    const expected = measureNativeLayout(document, options)
    expect(actual.quality).toEqual(expected.quality)
    expect(actual.selection).toEqual(expected.selection)
    expect(actual.pageCount).toBe(expected.pageCount)
  } finally { proof.mockRestore() }
  expect(timings.resolvedPlanCacheHits).toBeGreaterThan(0)
})

const normalizedSvg = (pages: string[]) => pages.map(page => page.replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi,
  value => Number(value).toPrecision(12)))

const rowReuseSources = [
  '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |{br} 3 4 5 6 | 7 1e 2e 3e |||',
  '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e |{br} 2e 3e 4e 5e | 6e 7e 1ee 2ee{/} |||\nL: 春夏秋冬山川天地春夏秋冬山川天地',
  '{4/4}\nN: {cresc}1 2 3 4 |{br} 5 6 7 1e{/} |{br} 1 2 3 4 |||\nB: 1d^ 5d^ | 5d^ 1^ | 1d^ 5d^ |',
  '{4/4}\nN: {inst}1 2 3 4 | 5 6 7 1e{/} |{br} 1 2 3 4 |||',
  '{4/4}\nN: {lg}1~1 2 3 |{br} {cresc}4 5 6 7 |{br} 1e 2e 3e 4e{/}{/} |||',
  '{2/4}\nN: ||: 1 2 |{br} 3 4 |\n---V1\nN: {lg}5 6 |{br} 7 1e{/} :||\n---V2\nN: 2e 3e |{br} 4e 5e |||',
  '{4/4}\nN: ||: 1 2 3 4 |{br} ' + '(1 2 3 4 5 6 7 1e) | '.repeat(8)
    + '\n---V1\nN: ' + '1 2 3 4 | '.repeat(5) + '5 6 7 1e :||\n---V2\nN: 2e 3e 4e 5e |||',
]

it.each(rowReuseSources)('preserves full numbered engraving when cross-tier row reuse is disabled (%#)', source => {
  const document = parseM3NDocument(source), options = { width: 528, pageMargin: 0, paged: true }
  const timings: Record<string, number> = {}
  const cached = layoutNativeScore(document, options, timings)
  const get = vi.spyOn(ScoreRowGeometryCache.prototype, 'get').mockReturnValue(undefined)
  const set = vi.spyOn(ScoreRowGeometryCache.prototype, 'set').mockImplementation(() => {})
  const plan = vi.spyOn(ScoreBreakPlanCache.prototype, 'get').mockReturnValue(undefined)
  try {
    const fresh = layoutNativeScore(document, options)
    expect(cached.options.minimumNoteGap).toBe(fresh.options.minimumNoteGap)
    expect(cached.breakSpacing).toBe(fresh.breakSpacing)
    expect(normalizedSvg(renderNativePages(cached))).toEqual(normalizedSvg(renderNativePages(fresh)))
  } finally { get.mockRestore(); set.mockRestore(); plan.mockRestore() }
  if (!source.includes('{lg}') && !source.includes('{cresc}') && !source.includes('{inst}')) {
    expect((timings.numericRowCacheHits ?? 0) + (timings.equivalentPlanHits ?? 0)).toBeGreaterThan(0)
  }
})

it('reuses an unchanged row even when the remaining tier partitions differ', () => {
  const document = parseM3NDocument('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |{br} ' + '(1 2 3 4 5 6 7 1e) | '.repeat(12))
  const options = { width: 528, pageMargin: 0, paged: true }, timings: Record<string, number> = {}
  const counts = [6, 12, 18].map(minimumNoteGap => layoutNativeScore(document,
    { ...options, minimumNoteGap, lineDensityTarget: minimumNoteGap === 18 ? .5 : 2/3 }).systems.length)
  expect(new Set(counts).size).toBeGreaterThan(1)
  layoutNativeScore(document, options, timings)
  expect((timings.numericRowCacheHits ?? 0) + (timings.equivalentPlanHits ?? 0)).toBeGreaterThan(0)
})

describe('tight 6px and loose 18px note spacing', () => {
  const options = { width: 320, pageMargin: 0, paged: true }
  const rows = (layout: ReturnType<typeof layoutNativeScore>) => layout.systems.map(system =>
    system.measures.map(measure => measure.columns.map(column => column.glyphs.map(glyph => [glyph.id, glyph.x]))))

  it('prepares three spacing tiers before selecting a canonical layout', () => {
    const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(16) + '\nL: ' + '春 天 花 开 '.repeat(16))
    const before = structuredClone(document), timings: Record<string, number> = {}
    const automatic = layoutNativeScore(document, { ...options, width: 540 }, timings)
    expect([6, 12, 18]).toContain(automatic.options.minimumNoteGap)
    expect(timings.lineBreakTrials).toBe(3)
    expect(document).toEqual(before)
  })

  it('selects continuous geometry without paper cost while prepared exports retain the paged plan', () => {
    const document = parseM3NDocument('{4/4}\nN: ' + '(1 2 3 4 5 6 7 1e) | '.repeat(31))
    const settings = { ...options, width: 540 }
    const automatic = layoutNativeScore(document, settings)
    expect([6, 12, 18]).toContain(automatic.options.minimumNoteGap)
    const continuous = layoutNativeScore(document, { ...settings, paged: false })
    expect(rows(layoutNativeScore(document, { ...settings, paged: false, coreGap: 32 }))).toEqual(rows(continuous))
    const prepared = PreparedNumberedNotationScore.measure(document, settings)
    const selected = prepared.detachPlan()!
    const restored = PreparedNumberedNotationScore.fromPlan(document, settings, selected)
    expect(prepared.renderContinuous()).toEqual(restored.renderContinuous())
    expect(prepared.renderPaged()).toEqual(NativeNumberedNotationScore.create(document).render(settings))
  })

  it('honors a fixed spacing override and validates supplied options before probing', () => {
    const document = parseM3NDocument('{4/4}\nN: 1 2 3 4 |||')
    expect(layoutNativeScore(document, { ...options, minimumNoteGap: 12 }).options.minimumNoteGap).toBe(12)
    expect(() => layoutNativeScore(document, { ...options, coreGap: -1 })).toThrow('非负有限数值')
  })
})

it.each([{width:480}, {width:640}, {width:720}])('isolates projection state between independent layouts ($width)', ({width}) => {
  const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(16) + '\nL: ' + '春 天 花 开 '.repeat(16)
  const document = parseM3NDocument(source), before = structuredClone(document)
  const settings = {width,pageMargin:0,paged:true}, timings: Record<string,number> = {}
  const automatic = layoutNativeScore(document,settings,timings)
  const reference = layoutNativeScore(document, {
    ...settings, coreGap:scoreVerticalSpacing().minimum, lineBreakMinimumNoteGap:automatic.breakSpacing,
  })
  repaginateNativeLayout(reference,true)
  expect(renderNativePages(automatic)).toEqual(renderNativePages(reference))
  expect(document).toEqual(before)
  expect(timings.projectionBuilds).toBe(1)
  expect(timings.projectionReuses).toBeGreaterThanOrEqual(1)
  expect(timings.relationPlanBuilds).toBe(1)
  expect(timings.relationPlanReuses).toBeGreaterThanOrEqual(1)
})

it('engraves identical forced partitions independently of their proposing tier', () => {
  const document = parseM3NDocument('{4/4}\nN: {inst}1 2 3 4{/} |{br} {lg}5 6 7 1e |{br} 2e 3e 4e 5e{/} |||\nL: 春夏秋冬山川天地春夏秋冬\nB: 1d^ 5d^ | 5d^ 1^ | 1d^ 5d^ |')
  const candidates = [6, 12, 18].map(lineBreakMinimumNoteGap => layoutNativeScore(document,
    { width: 720, pageMargin: 0, paged: true, lineBreakMinimumNoteGap }))
  const reference = normalizedSvg(renderNativePages(candidates[0]!))
  for (const candidate of candidates.slice(1)) expect(normalizedSvg(renderNativePages(candidate))).toEqual(reference)
  const timings: Record<string, number> = {}
  const selected = layoutNativeScore(document, { width: 720, pageMargin: 0, paged: true }, timings)
  expect(timings.lineBreakTrials).toBe(3)
  expect(timings.completedLayoutTrials).toBe(1)
  expect(selected.breakSpacing).toBe(18)
})


it.each([
  '{4/4}\nN: ' + '(1 2 3 4 5 6 7 1e) | '.repeat(12) + '\nL: ' + '春夏秋冬山川天地'.repeat(12),
  '{4/4}\nN: {lg}1 2 3 4 |{br} {cresc}5 6 7 1e |{br} 2e 3e 4e 5e{/}{/} |||\nB: 1d^ 5d^ | 5d^ 1^ | 1d^ 5d^ |',
])('preserves complete numbered SVG with the original tier completion order (%#)', source => {
  const document = parseM3NDocument(source), options = { width: 528, pageMargin: 0, paged: true }
  const prioritized = layoutNativeScore(document, options)
  const order = vi.spyOn(spacingTrials, 'orderScoreSpacingTrials')
    .mockImplementation(trials => trials.map((trial, index) => ({ trial, index })))
  try {
    const original = layoutNativeScore(document, options)
    expect(prioritized.breakSpacing).toBe(original.breakSpacing)
    expect(normalizedSvg(renderNativePages(prioritized))).toEqual(normalizedSvg(renderNativePages(original)))
  } finally { order.mockRestore() }
})

it('keeps detached measurements and repagination identical to independent full engraving', () => {
  let reused = 0
  // Complete every tier so common rows are exercised even when a cheaper
  // page proof would normally reject a whole partition before engraving.
  const ceiling = vi.spyOn(spacingTrials, 'scoreTierPageCeiling').mockReturnValue(undefined)
  try {
    const sources = [...rowReuseSources,
      '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |{br} ' + '(1 2 3 4 5 6 7 1e) | '.repeat(12)]
    // Pair each feature with a narrow and wide layout, rotating the three
    // widths and both policies. The last source exercises actual row reuse.
    for (const [index, source] of sources.entries()) for (const equalMeasures of [false, true]) {
      const width = [252, 528, 636][(index + Number(equalMeasures)) % 3]!
      const document = parseM3NDocument(source), before = structuredClone(document)
      const settings = { width, equalMeasures, pageMargin: 0, paged: true }
      const get = vi.spyOn(ScoreRowGeometryCache.prototype, 'get').mockReturnValue(undefined)
      let expected: ReturnType<typeof layoutNativeScore>
      try { expected = layoutNativeScore(document, settings) } finally { get.mockRestore() }
      const timings: Record<string, number> = {}
      const actual = measureNativeLayout(document, settings, timings)
      reused += timings.numericRowCacheHits ?? 0
      expect(actual.quality).toEqual(nativeLayoutQuality(expected))
      expect(actual.pageCount).toBe(expected.pages.length)
      expect(actual.systemCount).toBe(expected.systems.length)
      for (const pageHeight of [Infinity, 800]) for (const gap of [18, 28]) {
        const options = { pageHeight, gap, margin: actual.margin, maxGap: gap * 1.1 }
        expect(actual.pagination!(options)).toEqual(expected.pagination!(options))
      }
      expect(document).toEqual(before)
    }
    expect(reused).toBeGreaterThan(0)
  } finally { ceiling.mockRestore() }
})

it('retries a rejected partition without placing its slurs twice', () => {
  const document = parseM3NDocument('{4/4}\nN: {lg}1 2 3 4{/} | {lg}5 4 3 2{/} |||')
  const options = { width: 540, pageMargin: 0, paged: true, neighboringRows: false,
    spacingTiers: [{ noteGap: 6, lyricGap: 0 }, { noteGap: 12, lyricGap: 0 }] }
  const expected = renderNativePages(layoutNativeScore(document, options))
  const prepare = pagination.prepareScorePagination
  let rejected = false
  const spy = vi.spyOn(pagination, 'prepareScorePagination').mockImplementation((sources, policy) => {
    const fit = prepare(sources, policy)
    return settings => {
      const result = fit(settings)
      if (!rejected) {
        rejected = true
        throw Object.assign(new Error('Rejected after placement'), { code: 'M3N_PAGE_BOUND_REJECTED' })
      }
      return result
    }
  })
  try {
    const actual = renderNativePages(layoutNativeScore(document, options))
    expect(rejected).toBe(true)
    expect(actual).toEqual(expected)
  } finally { spy.mockRestore() }
})
