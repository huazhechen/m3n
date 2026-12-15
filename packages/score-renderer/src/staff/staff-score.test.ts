import { WidthSearchPruned } from '@m3n/numbered-notation/layout'
import { scorePageCost } from '@m3n/numbered-notation/layout-quality'
// @vitest-environment jsdom
import { analyzeM3N } from '@m3n/notation'
import * as pageBounds from '@m3n/numbered-notation/layout'
import { planScoreTier, scoreLayoutConfig, scoreReadingLayout, scoreFullWidthSpacing, scoreHorizontalComfort, withScoreWidthCandidatePolicy } from '@m3n/numbered-notation/layout'
import { describe, expect, it, vi } from 'vitest'
import { textMeasurer, xml } from './layout-svg.js'
import { createStaffMeasureMinimum, planStaffLines, prepareStaffLineGraph } from './line-layout.js'
import { projectStaffDocument } from './staff-document.js'
import { prepareStaffScore } from './staff-score.js'
import { prepareStaffLayout } from './staff-layout.js'
import * as staffBounds from './staff-system-lower-bound.js'
import * as staffSystems from './staff-system.js'
import * as lyricBounds from './staff-lyric-page-bound.js'
import { engraveStaffSystems } from './staff-system.js'
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
// jsdom has no SVG character-position API; compare engraving before browser
// text resolution here. The browser layout audit covers real browser text placement.
vi.mock('./svg-text.js', () => ({ resolveStaffText: () => {} }))

const explicitTiers = [{ noteGap: .8, lyricGap: 2 }, { noteGap: 2.4, lyricGap: 4 }]

it.each([false, true])('compares row-count plans and preserves both compound lyric rules, compact=%s', async compact => {
    const reading = scoreReadingLayout(compact)
    const source = '{4/4}\nN: ' + Array(8).fill('1 2 3 4').join(' | ') + ' |||\nL: ' + '春 天 花 开 '.repeat(8)
    const score = analyzeM3N(source).score
    const options = { width: 540, spacingTiers: explicitTiers }
    const expanded = await prepareStaffLayout(score, options)
    const original = await prepareStaffLayout(score, { ...options, neighboringRows: false })
    const byTier = await Promise.all(options.spacingTiers.map(tier =>
      prepareStaffLayout(score, { ...options, spacingTiers: [tier] })))
    withScoreWidthCandidatePolicy(reading, () => {
      const a = expanded.layoutInfo(), b = original.layoutInfo()
      const cost = (info: typeof a) => info.quality.totalCost + scorePageCost(info.pageCount)
      expect(cost(a)).toBeLessThanOrEqual(cost(b) + 1e-12)
      const candidates = byTier.map((layout, index) => {
        const info = layout.layoutInfo()
        expect(info.spacingTier).toEqual(options.spacingTiers[index])
        return info
      })
      expect(cost(a)).toBeCloseTo(Math.min(...candidates.map(cost)), 12)
      expect(candidates.map(info => info.spacingTier)).toContainEqual(a.spacingTier)
    })
  })
it('retains each written source identity when a displayed note covers tied continuations', async () => {
  for (const order of ['', '{order=A,A@D5}\n===A\n']) {
    const score = analyzeM3N(`{4/4}\n${order}N: 1~1~ 1^{tr} |||`).score
    const render = await prepareStaffScore(score, { width: 640 })
    expect(render.layoutInfo().displayedEvents).toBe(order ? 6 : 3)
    const host = document.createElement('div')
    host.append(...render(true))
    for (const id of ['m3n-e-1', 'm3n-e-2', 'm3n-e-3']) {
      const sources = host.querySelectorAll(`[data-m3n-id="${id}"]`)
      expect(sources).toHaveLength(order ? 2 : 1)
      for (const source of sources) expect(source.querySelector('use,path')).not.toBeNull()
    }
    const ids = [...host.querySelectorAll('[id]')].map(node => node.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const head of host.querySelectorAll('[data-m3n-id="m3n-e-1"]'))
      expect(head.querySelector('use,path')!.closest('[data-m3n-id]')).toBe(head)
  }
})

it.each([
  '{4/4}\nN: 1 2 3 4 | 5 6 7 1e |{br} 3 4 5 6 | 7 1e 2e 3e |||',
  '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e |{br} 2e 3e 4e 5e | 6e 7e 1ee 2ee{/} |||\nB: 1d^ 5d^ | 5d^ 1^ | 1d^ 5d^ | 5d^ 1^ |\nL: 春夏秋冬山川天地春夏秋冬山川天地',
  '{equal-measures=true}{key=F#}{4/4}\nN: {lg}1# (2 3) 4 5 | 6 7 1e 2e |{br} 3e 4e 5e 6e | 7e 1ee 2ee 3ee{/} |||\nL1: A-long-word in the wind over the hill\nL2: 春夏秋冬山川天地风云日月星河',
  '{4/4}\nN: {lg}' + '((1 2 3 4)) ((5 6 7 1e)) ((2e 3e 4e 5e)) ((6e 7e 1ee 2ee)) | '.repeat(3)
    + '1^^{/} |||\nL: ' + 'springtime '.repeat(48),
])('preserves full staff engraving when cross-tier row reuse is disabled (%#)', async source => {
  const score = analyzeM3N(source).score
  const hit = vi.spyOn(pageBounds.ScoreRowGeometryCache.prototype, 'get')
  const plan = vi.spyOn(pageBounds.ScoreBreakPlanCache.prototype, 'get')
  const cached = await prepareStaffScore(score, { width: 528 })
  const actual = cached.measurementInfo()
  const hits = [...hit.mock.results, ...plan.mock.results].filter(result => result.value !== undefined).length
  hit.mockImplementation(() => undefined)
  plan.mockImplementation(() => undefined)
  const set = vi.spyOn(pageBounds.ScoreRowGeometryCache.prototype, 'set').mockImplementation(() => {})
  try {
    const fresh = await prepareStaffScore(score, { width: 528 })
    expect(actual).toEqual(fresh.measurementInfo())
    const normalize = (render: typeof fresh) => render(true).map(svg => svg.outerHTML.replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi,
      value => Number(value).toPrecision(12)))
    expect(normalize(cached)).toEqual(normalize(fresh))
    if (!source.includes('{lg}')) expect(hits).toBeGreaterThan(0)
  } finally { hit.mockRestore(); set.mockRestore(); plan.mockRestore() }
})

it('rejects impossible fixed plans before preparing exact row geometry', async () => {
  const score = analyzeM3N('{4/4}\nN: ' + Array(24).fill('1 2 3 4 ||{br}').join(' ')).score
  const baseline = await prepareStaffScore(score, { width: 564 })
  const info = baseline.measurementInfo()
  expect(info.pageCount).toBeGreaterThan(1)
  const widthBound = { width: 570, quality: 1 / (1 + info.quality.totalCost + scorePageCost(1)) }
  const geometry = vi.spyOn(staffSystems, 'engraveStaffSystems')
  const reject = async () => {
    const candidate = await prepareStaffScore(score, { width: 564 })
    expect(() => withScoreWidthCandidatePolicy({ widthBound }, () => candidate.measurementInfo()))
      .toThrow(WidthSearchPruned)
  }
  try {
    await reject()
    const calls = geometry.mock.calls.length
    geometry.mockClear()
    const coarse = vi.spyOn(pageBounds, 'scoreCorePageLowerBound').mockReturnValue(1)
    const cost = vi.spyOn(pageBounds, 'scoreCorePageCostCanWin').mockReturnValue(true)
    const plan = vi.spyOn(pageBounds, 'scoreCorePagePlanCanWin').mockReturnValue(true)
    try { await reject() } finally { coarse.mockRestore(); cost.mockRestore(); plan.mockRestore() }
    expect(calls).toBeLessThan(geometry.mock.calls.length)
  } finally { geometry.mockRestore() }
})

it.each(['sparse', 'dense', 'scattered-text', 'lyrics'])('completes the exact long plan when optional attachment bounds cannot be prepared (%s)', async mode => {
  const dense = mode === 'dense', scattered = mode === 'scattered-text'
  // Repeated instructions across a long score are sparse on each row, even
  // though their total exceeds the lyric-density threshold.
  const source = '{4/4}\nN: ' + Array.from({ length: scattered ? 32 : 16 }, (_, index) =>
    `${dense || index === 0 || scattered && index % 4 === 0 ? '{text="direction"} ' : ''}1 2 3 4 ||{br}`).join(' ')
    + (mode === 'lyrics' ? '\nL: ' + '春 天 花 开 '.repeat(16) : '')
  const score = analyzeM3N(source).score
  const baseline = await prepareStaffScore(score, { width: 564 })
  const expected = baseline.measurementInfo()
  expect(expected.rows).toBeGreaterThanOrEqual(16)
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(baseline.pageCount(true)))
  const spy = vi.spyOn(staffBounds, 'staffSystemLowerBound').mockImplementation(() => { throw new Error('Optional bound unavailable') })
  try {
    const actual = await prepareStaffScore(score, { width: 564 })
    expect(withScoreWidthCandidatePolicy({ widthBound: { width: 570, quality } }, () => actual.measurementInfo())).toEqual(expected)
    if (dense) expect(spy).not.toHaveBeenCalled()
    else expect(spy).toHaveBeenCalled()
    expect(actual(true).map(svg => svg.outerHTML)).toEqual(baseline(true).map(svg => svg.outerHTML))
  } finally { spy.mockRestore() }
})

it('preserves measured and painted dense lyric plans when the lightweight proof is bypassed', async () => {
  const score = analyzeM3N('{4/4}\nN: ' + '{lg}1d/ 3/ ((5 6 7)) 1e 2ee{/} | 0 2 3 4 | '.repeat(18)
    + '\nL1: ' + '(春夏) 天 地 风 云 星 月 山 川 花 开 '.repeat(18)
    + '\nL2: ' + 'Blue twin-kle bright sun % _ morn-ing light sky '.repeat(18)).score
  const baseline = await prepareStaffScore(score, { width: 564 })
  const expected = baseline.measurementInfo(), painted = baseline(true).map(svg => svg.outerHTML)
  const spy = vi.spyOn(lyricBounds, 'staffLyricPageBound').mockReturnValue(undefined)
  try {
    const actual = await prepareStaffScore(score, { width: 564 })
    expect(actual.measurementInfo()).toEqual(expected)
    expect(actual(true).map(svg => svg.outerHTML)).toEqual(painted)
    expect(spy).toHaveBeenCalled()
  } finally { spy.mockRestore() }
})

it.each(['short', 'wrapped', 'dense'])('retains exact long instruction plans under a vertical-cost bound (%s)', async mode => {
  const text = mode === 'wrapped' ? 'a longer performance instruction '.repeat(8) : '  slow  '
  const score = analyzeM3N('{4/4}\nN: ' + Array.from({ length: 12 }, (_, i) =>
    `${mode === 'dense' || i % 4 === 0 ? `{text="${text}"}` : ''} (1 3) (5 1e) (3e 5e) (1ee 3ee) ||{br}`).join(' ')).score
  const width = mode === 'wrapped' ? 534 : 648
  const reference = await prepareStaffScore(score, { width })
  const expected = reference.measurementInfo(), painted = reference(true).map(svg => svg.outerHTML)
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount))
  const actual = await prepareStaffScore(score, { width })
  expect(withScoreWidthCandidatePolicy({ widthBound: { width: width + 6, quality } }, () => actual.measurementInfo())).toEqual(expected)
  expect(actual(true).map(svg => svg.outerHTML)).toEqual(painted)
  const spy = vi.spyOn(pageBounds, 'scoreCorePageCostCanWin').mockReturnValue(true)
  try {
    const unpruned = await prepareStaffScore(score, { width })
    expect(withScoreWidthCandidatePolicy({ widthBound: { width: width + 6, quality } }, () => unpruned.measurementInfo())).toEqual(expected)
    expect(unpruned(true).map(svg => svg.outerHTML)).toEqual(painted)
  } finally { spy.mockRestore() }
})

it('prepares exact staff plans before engraving and preserves full geometry under delayed completion', async () => {
  const score = analyzeM3N("{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '1^^ |||').score
  const render = await prepareStaffScore(score, { width: 606 })
  const lower = render.prepareMeasurement().lowerBound
  const expected = await prepareStaffScore(score, { width: 606 })
  const info = render.measurementInfo(), reference = expected.measurementInfo()
  expect(info).toEqual(reference)
  expect(lower).toBeLessThanOrEqual(info.quality.totalCost + scorePageCost(info.pageCount) + 1e-8)
  expect(render.layoutInfo()).toEqual(expected.layoutInfo())
  expect(render(true).map(svg => svg.outerHTML)).toEqual(expected(true).map(svg => svg.outerHTML))
})

describe('staff page packing', () => {
  it('keeps cross-row relations when outside rows supply topology without spacing', () => {
    const score = analyzeM3N('{4/4}\nN: (1 2 3 4 | 5 6 7 1e | 2e 3e 4e 5e) |||').score
    const projected = projectStaffDocument(score), measure = textMeasurer()
    const graph = prepareStaffLineGraph(projected, 600, false, measure, .6)
    const lines = graph.makeLines([1, 2, 3], false)
    const expected = engraveStaffSystems(projected, lines, 600, measure, .6, false)
    for (let row = 0; row < 3; row++) {
      const eventMeasures = new Map<string, number>()
      graph.measured.forEach((member, index) => {
        for (const lane of [member.measure.melody, member.measure.bass]) for (const event of lane) {
          eventMeasures.set(event.id, index)
          for (const child of event.children ?? []) eventMeasures.set(child.id, index)
        }
      })
      const line = graph.makeLines([row + 1], false, row, false)[0]!
      const actual = engraveStaffSystems(projected, [line], 600, measure, .6, false, 1, undefined, 0,
        id => { const index = eventMeasures.get(id); return index === undefined ? undefined : index < row ? -1 : index > row ? 1 : 0 }, true)[0]!
      expect(actual.ink).toEqual(expected[row]!.ink)
      expect(actual.materializeInk).toBeTypeOf('function')
      actual.materializeInk?.()
      expect(actual.materializeInk).toBeUndefined()
      expect(actual.pieces).toEqual(expected[row]!.pieces)
      expect(actual.spacingPieces).toEqual(expected[row]!.spacingPieces)
      expect(actual.edgePieces).toEqual(expected[row]!.edgePieces)
      expect(xml(actual.node)).toBe(xml(expected[row]!.node))
    }
  })
  it('reuses engraving across gap fits with the same geometry and SVG as fresh layouts', async () => {
    // Long-score width retention is covered below. This small polyphonic
    // fixture isolates gap reuse, lyrics and a relation spanning both rows.
    const score = analyzeM3N('{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e |{br} 2e 3e 4e 5e | 6e 7e 1ee 2ee{/} |||\nB: 1d^ 5d^ | 5d^ 1^ | 1d^ 5d^ | 5d^ 1^ |\nL: 春夏秋冬山川天地春夏秋冬山川天地').score
    const shared = await prepareStaffScore(score, { width: 550, coreGap: 20 })
    expect(shared.measurementInfo().rows).toBeGreaterThan(1)
    shared.pageCount(true)
    shared.continuousHeight()
    const freshByGap = new Map<number, Awaited<ReturnType<typeof prepareStaffScore>>>()
    for (const gap of [20, 48, 32, 20]) {
      let fresh = freshByGap.get(gap)
      if (!fresh) freshByGap.set(gap, fresh = await prepareStaffScore(score, { width: 550, coreGap: gap }))
      expect(shared.continuousHeight(gap)).toBe(fresh.continuousHeight())
      for (const paged of [false, true]) {
        expect(shared(paged, gap).map(svg => svg.outerHTML)).toEqual(fresh(paged).map(svg => svg.outerHTML))
      }
    }
    for (const gap of [-1, NaN, Infinity]) {
      expect(() => shared.continuousHeight(gap)).toThrow('行距无效')
      expect(() => shared(false, gap)).toThrow('行距无效')
    }
  })

  it('compares all minimum tiers using the same physical spacing objective', async () => {
    const score = analyzeM3N("{4/4}\nN: " + '1 2 3 4 | '.repeat(8) + '1^^ |||').score
    const info = (await prepareStaffScore(score, { width: 768 })).layoutInfo()
    expect(info.pageCount).toBe(1)
    const document = projectStaffDocument(score)
    const width = 768 - scoreLayoutConfig.staff.singleGutter - scoreLayoutConfig.staff.rightGutter
    // Tiers propose breaks, but every proposal is positioned on the same tight geometry.
    const canonical = prepareStaffLineGraph(document, width, false, textMeasurer(),
      scoreLayoutConfig.staff.noteGapCandidates[0]!, undefined, undefined, { pageWidth: 768 })
    for (const spacing of scoreLayoutConfig.staff.noteGapCandidates) {
      const graph = prepareStaffLineGraph(document, width, false, textMeasurer(), spacing)
      const ends = planScoreTier(graph.candidates, spacing === scoreLayoutConfig.staff.noteGapCandidates.at(-1) ? .5 : 2/3)
      if (!ends) continue
      const lines = canonical.makeLines(ends)
      const quality = scoreFullWidthSpacing(lines, scoreHorizontalComfort('staff'))
      expect(info.quality.spacingCost).toBeLessThanOrEqual(quality.spacingCost + 1e-9)
    }
  })

  it('uses the loose tier when every candidate has the same physical spacing quality', async () => {
    const score = analyzeM3N('{4/4}\nN: 1^^ |||').score
    // No real interval: all tiers have exactly zero spacing cost.
    for (const part of score.parts.values()) part.melody[0]!.right = 'invis'
    const render = await prepareStaffScore(score, { width: 640 })
    const info = render.layoutInfo()
    expect(info.pageCount).toBe(1)
    expect(info.lines).toHaveLength(1)
    expect(info.quality.lineDensityVariation).toBe(0)
    expect(info.quality.lastLineSlack).toBe(0)
    expect(info.spacing).toBe(scoreLayoutConfig.staff.noteGapCandidates.at(-1))
    expect(render.pageCount(false)).toBe(1)
    expect(render.pageCount(true)).toBe(1)
  })

  it('engraves internal tuplet ties with lyrics on their starting notes', async () => {
    const score = analyzeM3N('{2/4}\nN: ([3~ 3 3:2]) ([5 5~ 5:2]) |||\nL: 春夏秋冬').score
    const projected = projectStaffDocument(score), measure = textMeasurer()
    const lines = planStaffLines(projected, 600, false, measure, 0.25)
    const markup = engraveStaffSystems(projected, lines, 600, measure, 0.25, false).map(system => xml(system.node)).join('')
    expect(markup.match(/class="tie"/g)).toHaveLength(2)
    const holder = document.createElement('div')
    holder.innerHTML = markup
    expect(holder.querySelector('#m3n-e-1-n1-v1')?.textContent).toBe('春')
    expect(holder.querySelector('#m3n-e-1-n1-v1')?.getAttribute('data-m3n-tuplet-slot')).toBe('0')
    expect(holder.querySelector('#m3n-e-1-n3-v1')?.getAttribute('data-m3n-tuplet-slot')).toBe('2')
    expect(holder.querySelector('#m3n-e-1-n2-v1')).toBeNull()
    expect(holder.querySelector('#m3n-e-1-n3-v1')?.textContent).toBe('夏')
  })
  it('engraves a partial tuplet slur from the second child rather than the group start', () => {
    const engrave = (body: string) => {
      const projected = projectStaffDocument(analyzeM3N('{4/4}\nN: ' + body + ' 1^. |||').score)
      const measure = textMeasurer(), lines = planStaffLines(projected, 600, false, measure, 0.25)
      const holder = document.createElement('div')
      holder.innerHTML = engraveStaffSystems(projected, lines, 600, measure, 0.25, false).map(system => xml(system.node)).join('')
      const slur = holder.querySelector('g.slur path')!
      expect(slur).not.toBeNull()
      expect(holder.querySelectorAll('g.slur')).toHaveLength(1)
      expect(holder.querySelectorAll('g.tie')).toHaveLength(0)
      return slur.getAttribute('d')!.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
    }
    const partial = engrave('([3 {lg}4 5{/}:2])')
    const whole = engrave('{lg}([3 4 5:2]){/}')
    expect(partial[0]).toBeGreaterThan(whole[0]!)
    expect(partial[6]).toBeCloseTo(whole[6]!)
  })

  it('caches candidate layouts without mutating input or changing pagination geometry', async () => {
    const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(8) + '1^^ |||'
    const score = analyzeM3N(source).score
    const before = structuredClone(score)
    const prepared = await prepareStaffScore(score, { width: 550 })
    for (const width of [540, 550, 720]) {
      const count = prepared.pageCount(true, width)
      expect(count).toBeGreaterThan(0)
      const layout = prepared.layoutInfo(width)
      expect(layout.pages).toHaveLength(count)
      if (width === 550) expect(prepared.measurementInfo()).toEqual({
        quality: layout.quality, rows: layout.lines.length, pageCount: count, spacingTier: layout.spacingTier,
      })
      expect(prepared.pageCount(true, width)).toBe(count)

    }
    expect((await prepareStaffScore(score, { width: 550 })).layoutInfo()).toEqual(prepared.layoutInfo(550))
    expect(score).toEqual(before)
  }, 120_000)
})

it('avoids an isolated final system at fixed width', async () => {
  const score = analyzeM3N("{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '1^^ |||').score
  const before = structuredClone(score)
  const prepared = await prepareStaffScore(score, { width: 640 })
  const info = prepared.layoutInfo()
  expect(info.pages.length).toBeGreaterThan(0)
  if (info.pages.length > 1) expect(info.pages.at(-1)!.systems.length).toBeGreaterThanOrEqual(2)
  expect(info.pageFit.pageRows.reduce((sum, count) => sum + count, 0)).toBe(info.lines.length)
  expect(info.lines.every(line => Number.isFinite(line.localReadingPenalty))).toBe(true)
  expect(score).toEqual(before)
}, 30_000)


it('reuses full-row rhythm measurements across break plans without sharing mutable line targets',()=>{
 const score=analyzeM3N('{4/4}\nN: 1 2 3 4 | (5 6) 7 1e 2e | 3e 4e 5e 6e |||').score
 const projected=projectStaffDocument(score),measure=textMeasurer()
 const minimum=createStaffMeasureMinimum(false,measure)
 minimum.rhythmic=vi.fn(minimum.rhythmic!)
 const graph=prepareStaffLineGraph(projected,600,false,measure,.6,minimum)
 const first=graph.makeLines([1,3])
 const calls=vi.mocked(minimum.rhythmic).mock.calls.length
 first[0]!.target=1;first[0]!.measures.pop()
 expect(graph.makeLines([1,3])).toEqual(prepareStaffLineGraph(projected,600,false,measure,.6).makeLines([1,3]))
 expect(vi.mocked(minimum.rhythmic).mock.calls).toHaveLength(calls)
 graph.makeLines([2,3])
 const more=vi.mocked(minimum.rhythmic).mock.calls.length
 expect(more).toBeGreaterThan(calls)
 graph.makeLines([2,3])
 expect(vi.mocked(minimum.rhythmic).mock.calls).toHaveLength(more)
 expect(graph.makeLines([1],false,0,false)[0]!.unitRhythmicGap).toBeUndefined()
})

it('publishes a complete staff candidate or rejects its entire width under exact total-cost bounds', async () => {
  const score = analyzeM3N('{4/4}\nN: {p}(1 2 3 4 | 5 6 7 1e) | 2e 3e 4e 5e |||').score
  const baseline = await prepareStaffScore(score, {width:564})
  const expected = baseline.measurementInfo()
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(baseline.pageCount(true)))
  for (const widthBound of [{width:570,quality}, {width:528,quality:quality / 2}]) {
    const actual = await prepareStaffScore(score, {width:564})
    expect(withScoreWidthCandidatePolicy({widthBound}, () => actual.measurementInfo())).toEqual(expected)
    expect(actual(true).map(svg => svg.outerHTML)).toEqual(baseline(true).map(svg => svg.outerHTML))
  }
  const rejected = await prepareStaffScore(score, {width:564})
  try {
    withScoreWidthCandidatePolicy({widthBound:{width:528,quality:1}}, () => rejected.measurementInfo())
    throw new Error('Expected certified rejection')
  } catch (error) {
    expect(error).toBeInstanceOf(WidthSearchPruned)
  }
})


it.each([false, true])('preserves long exact plans across unpositioned core proofs, headings and shortened rows (equal %s)', async equal => {
  const source = `{equal-measures=${equal}}{key=C}{4/4}\nN: ` + Array.from({ length: 20 }, (_, index) =>
    `${index === 8 ? '\n===Bridge{br}\nN: ' : ''}${index === 0 ? '{text="steady"} ' : ''}${index === 19 ? '0^^' : index % 2 ? '(1ee 3e 5e 7e) 2e 4e' : '(1dd# 3d 5d 7d) 2d 4d'}${index % 5 === 0 ? '{tr}' : ''} ||{br}`).join(' ')
  const score = analyzeM3N(source).score
  const width = equal ? 720 : 528
  const baseline = await prepareStaffScore(score, { width })
  const expected = baseline.measurementInfo()
  const widthBound = { width: width + 6, quality: 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount)) }
  const candidate = await prepareStaffScore(score, { width })
  expect(withScoreWidthCandidatePolicy({ widthBound }, () => candidate.measurementInfo())).toEqual(expected)
  expect(candidate(true).map(svg => svg.outerHTML)).toEqual(baseline(true).map(svg => svg.outerHTML))
})


it.each([1, 2, 4, 8])('preserves exact multi-page staff geometry under paper weight %s and incumbent proofs', async pageCostWeight => {
  const score = analyzeM3N('{4/4}\nN: ' + '1 2 3 4 ||{br} '.repeat(24) + '\nL: ' + '春 天 花 开 '.repeat(24)).score
  const baseline = await prepareStaffScore(score, { width: 564 })
  const expected = withScoreWidthCandidatePolicy({ pageCostWeight }, () => baseline.measurementInfo())
  expect(expected.pageCount).toBeGreaterThan(1)
  const quality = 1 / (1 + expected.quality.totalCost + scorePageCost(expected.pageCount, pageCostWeight))
  const actual = await prepareStaffScore(score, { width: 564 })
  expect(withScoreWidthCandidatePolicy({ pageCostWeight, widthBound: { width: 570, quality } }, () => actual.measurementInfo()))
    .toEqual(expected)
  const prepared = await prepareStaffScore(score, { width: 564 })
  const lower = withScoreWidthCandidatePolicy({ pageCostWeight }, () => prepared.prepareMeasurement().lowerBound)
  expect(lower).toBeLessThanOrEqual(expected.quality.totalCost + scorePageCost(expected.pageCount, pageCostWeight) + 1e-8)
  expect(actual(true).map(svg => svg.outerHTML)).toEqual(baseline(true).map(svg => svg.outerHTML))
})


it.each([[false, false], [true, false], [false, true], [true, true]])('compares compound tiers against exact staff layouts, paged=%s compact=%s', async (paged, compact) => {
  const score = analyzeM3N('{4/4}\nN: ' + '1 2 3 4 | '.repeat(28) + '\nL: ' + '春 天 花 开 '.repeat(28)).score
  const policy = pageBounds.scoreReadingLayout(compact), spacingTiers = explicitTiers
  const run = <T,>(measure: () => T) => withScoreWidthCandidatePolicy(policy, measure)
  const settings = { width: 600, paged }
  const candidates = await Promise.all(spacingTiers.map(tier => prepareStaffScore(score, { ...settings, lineBreakMinimumNoteGap: tier.noteGap, minimumLyricGap: tier.lyricGap })))
  const expected = run(() => pageBounds.selectScoreSpacingTrial(candidates, (render, index) => {
    const info = render.measurementInfo()
    return { pages: paged ? info.pageCount : 1, cost: info.quality.totalCost, spacing: spacingTiers[index]!.noteGap }
  })!.trial)
  const actual = await prepareStaffScore(score, { ...settings, spacingTiers })
  expect(run(() => actual.measurementInfo())).toEqual(run(() => expected.measurementInfo()))
  expect(run(() => actual(paged).map(svg => svg.outerHTML))).toEqual(run(() => expected(paged).map(svg => svg.outerHTML)))
  if (paged) {
    const bounded = await prepareStaffScore(score, { ...settings, spacingTiers })
    const info = run(() => expected.measurementInfo())
    const quality = 1 / (1 + info.quality.totalCost + scorePageCost(info.pageCount, policy.pageCostWeight))
    const lower = run(() => bounded.prepareMeasurement().lowerBound)
    expect(lower).toBeLessThanOrEqual(1 / quality - 1 + 1e-8)
    expect(withScoreWidthCandidatePolicy({ ...policy, widthBound: { width: 610, quality } }, () => bounded.measurementInfo())).toEqual(info)
  }
})

it('avoids isolated rest rows and respects forced breaks with no rhythmic interval', async () => {
  const options = { width: 540, spacingTiers: scoreReadingLayout(false).spacingTiers.staff }
  const score = analyzeM3N('{4/4}\nN: {rest=2} | ' + '2 3 4 5 | '.repeat(10) + '{rest=2} |||').score
  const info = (await prepareStaffLayout(score, options)).layoutInfo()
  expect(info.lines.length).toBeGreaterThan(1)
  expect(info.lines.every(row => row.rhythmicGaps.length)).toBe(true)
  const forced = analyzeM3N('{4/4}\nN: {rest=2} | {br} 2 3 4 5 |||').score
  const result = (await prepareStaffLayout(forced, options)).layoutInfo()
  expect(result.lines).toHaveLength(2)
  expect(result.lines[0]!.rhythmicGaps).toEqual([])
  expect(result.quality.spacingExpandedCost).toBeGreaterThan(0)
})

it('includes unavoidable rapid turns in staff measurements and preserves the rendered page count', async () => {
  const score = analyzeM3N('{1/4}{120qpm}\nN: ' + Array(18).fill('((1 2 3 4))').join(' | {br} ')).score
  const render = await prepareStaffScore(score, { width: 360 })
  const info = render.layoutInfo()
  expect(info.pageCount).toBeGreaterThan(1)
  expect(info.quality.pageTurnCost).toBe((info.pageCount - 1) * .25)
  expect(render(true)).toHaveLength(info.pageCount)
  expect(render(false)).toHaveLength(1)
})
