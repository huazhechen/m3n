import { parseM3NDocument } from '@m3n/notation'
import { afterEach, expect, it, vi } from 'vitest'
import { exactScoreWidthPolicy, withScoreWidthCandidatePolicy } from './layout/width-candidate-policy.js'
import { WidthSearchPruned } from './layout/width-search-error.js'
import { layoutNativeScore, measureNativeLayout, prepareNativeMeasurement, materializeNativeMeasurement, NativeLayoutTask } from './native-layout.js'
import { DefaultTextMeasurer, NumberedTextMeasurementCache } from './native-measure.js'
import { PreparedNumberedNotationScore } from './native-score.js'
import { renderNativePages } from './native-svg.js'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('measurement arenas preserve retained candidates and final drawings', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(16) + '1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const retained: Array<{ measured: PreparedNumberedNotationScore; reference: PreparedNumberedNotationScore }> = []
  const fresh = new Map<number, PreparedNumberedNotationScore>()
  for (const width of [528, 720, 528]) {
    const options = { width, pageMargin: 0 }
    const measured = PreparedNumberedNotationScore.measure(document, { ...options, layoutTask, textMeasurementCache })
    let reference = fresh.get(width)
    if (!reference) fresh.set(width, reference = new PreparedNumberedNotationScore(document, options))
    expect(measured.quality).toEqual(reference.quality)
    expect(measured.pageCount).toBe(reference.pageCount)
    expect(measured.systemCount).toBe(reference.systemCount)
    expect(measured.continuousHeight()).toBe(reference.continuousHeight())
    retained.push({ measured, reference })
  }
  for (const { measured, reference } of retained) {
    expect(measured.continuousHeight()).toBe(reference.continuousHeight())
    expect(measured.renderPaged()).toEqual(reference.renderPaged())
    expect(measured.renderContinuous()).toEqual(reference.renderContinuous())
  }
}, 60000)

it('reuses independent rows alongside changing rows with cross-row attachments', () => {
  const document = parseM3NDocument('{4/4}\nN: ' + '((1 2 3)) 4 5 | '.repeat(2)
    + '([123:2]) 4 5 6 | '.repeat(2)
    + '{cresc}1 2 3 4 |{br} 5 6 7 1e{/} | ' + '((2 3 4)) 5 6 | '.repeat(4)
    + '{lg}1 2 3 4 | 5 6 7 1e{/} |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  for (const width of [400, 560, 400]) {
    const options = { width, pageMargin: 0, measureNumbers: true }
    const measured = PreparedNumberedNotationScore.measure(document, { ...options, layoutTask, textMeasurementCache })
    const reference = new PreparedNumberedNotationScore(document, options)
    expect(measured.quality).toEqual(reference.quality)
    expect(measured.systemCount).toBe(reference.systemCount)
    expect(measured.pageCount).toBe(reference.pageCount)
    expect(measured.renderPaged()).toEqual(reference.renderPaged())
  }
})

it('detaches borrowed glyphs, controls and split columns without changing preparation or earlier layouts', () => {
  const document = parseM3NDocument('{4/4}\nN: {inst}{lg}' + '1 2 3 4 | {key=G}5 6 7 1e | '.repeat(8) + '{/}{/} 1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const options = { width: 720, minimumNoteGap: 16, paged: true, pageMargin: 0, wrapWidthRatio: .3 }
  layoutNativeScore(document, { ...options, layoutTask, textMeasurementCache })
  const preparation = layoutTask.preparationFor(document, options, textMeasurementCache)
  const measured = structuredClone(preparation.measuredProjections)
  const rejected: Record<string, number> = {}
  expect(() => withScoreWidthCandidatePolicy({ widthBound: { width: 534, quality: 1 } },
    () => layoutNativeScore(document, { ...options, width: 534, layoutTask, textMeasurementCache }, rejected)))
    .toThrow(WidthSearchPruned)
  expect(rejected.deferredGlyphCopyMs).toBeUndefined()
  expect(preparation.measuredProjections).toEqual(measured)
  const saved: Array<{ layout: ReturnType<typeof layoutNativeScore>; svg: string[] }> = []
  for (const width of [320, 534, 720]) {
    const timings: Record<string, number> = {}
    const layout = layoutNativeScore(document, { ...options, width, layoutTask, textMeasurementCache }, timings)
    if (width === 320) expect(layout.systems.some(system => system.measures.some(measure => measure.continuation))).toBe(true)
    const svg = renderNativePages(layout)
    expect(svg).toEqual(renderNativePages(layoutNativeScore(document, { ...options, width })))
    expect(timings.deferredGlyphCopyMs).toBeGreaterThanOrEqual(0)
    expect(preparation.measuredProjections).toEqual(measured)
    saved.push({ layout, svg })
    for (const prior of saved) expect(renderNativePages(prior.layout)).toEqual(prior.svg)
  }
})

it('shares unplaced preparation across widths and settings without sharing placement', () => {
  // Retention above covers a long arrangement. A compact polyphonic score
  // isolates each cache boundary, including returning to the original width.
  const document = parseM3NDocument('{title="缓存边界"}{key=G}{4/4}\nN: '+ '1 2 3 4 | 5 6 7 1e |{br} '.repeat(4) + '\nL: '+ '缓 存 边 界 宽 度 回 返 '.repeat(4) + '\nB: '+ '1d 3d 5d 1 | 5d 7d 2 5 | '.repeat(4))
  const before = structuredClone(document), layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const variants = [{}, { includeBass: false }, { transpose: 5 }, { tempoScale: 1.2 }, { measureNumbers: true, equalMeasures: true }, { minimumLyricGap: 4 }, { minimumLyricGap: 2 }, { minimumLyricGap: 4 }]
  // Cross the width boundary for every projection variant. The case above
  // already tests returning to the original width after an intervening probe.
  for (const variant of variants) for (const width of [480, 720]) {
    const options = { width, pageMargin: 0, paged: true, ...variant }
    const timings: Record<string, number> = {}
    const actual = layoutNativeScore(document, { ...options, layoutTask, textMeasurementCache }, timings)
    const reference = layoutNativeScore(document, options)
    expect(renderNativePages(actual)).toEqual(renderNativePages(reference))
    expect(actual.options.minimumNoteGap).toBe(reference.options.minimumNoteGap)
    if (width === 720) expect(timings.projectionBuilds).toBeUndefined()
    // Mutating one candidate must not modify the shared unplaced preparation.
    actual.projection.glyphs[0]!.x = -100000
  }
  expect(document).toEqual(before)
}, 60000)

it('keeps shared relation lookups intact when deferred widths complete in reverse order', () => {
  const document = parseM3NDocument('{4/4}\nN: {lg}' + '((1 2 3)) 4 5 | '.repeat(8) + '{/} 1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const options = { paged: true, pageMargin: 0, wrapWidthRatio: .4 }
  measureNativeLayout(document, { ...options, width: 640, layoutTask, textMeasurementCache })
  const preparation = layoutTask.preparationFor(document, { ...options, width: 640 }, textMeasurementCache)
  const unplaced = structuredClone(preparation.measuredProjections)
  const pending = [320, 528, 640].map(width => ({ width,
    trial: prepareNativeMeasurement(document, { ...options, width, layoutTask, textMeasurementCache }) }))
  try {
    for (const { width, trial } of pending.reverse()) {
      const measured = trial.complete()
      const reference = measureNativeLayout(document, { ...options, width })
      expect(measured.quality).toEqual(reference.quality)
      expect(measured.selection).toEqual(reference.selection)
      expect(measured.pageCount).toBe(reference.pageCount)
      expect(measured.systemCount).toBe(reference.systemCount)
      expect(preparation.measuredProjections).toEqual(unplaced)
      const actual = layoutNativeScore(document, { ...options, width, layoutTask, textMeasurementCache })
      expect(renderNativePages(actual)).toEqual(renderNativePages(layoutNativeScore(document, { ...options, width })))
      actual.relations[0]!.first.x = -100000
      actual.relations[0]!.level = 100000
    }
  } finally { for (const { trial } of pending) trial.dispose() }
})

it('rebuilds preparation for new tasks, changed fonts, changed measurers and changed metric caches', () => {
  const face = { status: 'loaded' }, fonts = new Set([face])
  vi.stubGlobal('document', { fonts })
  const document = parseM3NDocument('{4/4}\nN: {lg}1 2 3 4{/} |||')
  let task = new NativeLayoutTask(), cache = new NumberedTextMeasurementCache(), measurer = new DefaultTextMeasurer()
  const run = () => {
    const timings: Record<string, number> = {}
    layoutNativeScore(document, { width: 640, paged: true, layoutTask: task, textMeasurementCache: cache, textMeasurer: measurer }, timings)
    return timings
  }
  expect(run().projectionBuilds).toBe(1)
  expect(run().projectionBuilds).toBeUndefined()
  face.status = 'loading'
  expect(run().projectionBuilds).toBe(1)
  fonts.add({ status: 'loaded' })
  expect(run().projectionBuilds).toBe(1)
  measurer = new DefaultTextMeasurer()
  expect(run().projectionBuilds).toBe(1)
  cache = new NumberedTextMeasurementCache()
  expect(run().projectionBuilds).toBe(1)
  task = new NativeLayoutTask()
  expect(run().projectionBuilds).toBe(1)
})

it('horizontal screening preserves complete engraving and rejects only certified scores', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(16) + '1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  for (const width of [528, 624, 768]) {
    const options = { width, paged: true, pageMargin: 0, layoutTask, textMeasurementCache }
    const reference = layoutNativeScore(document, options)
    const screened = withScoreWidthCandidatePolicy({ widthBound: { width, quality: 0 } },
      () => layoutNativeScore(document, options))
    expect(renderNativePages(screened)).toEqual(renderNativePages(reference))
    expect(() => withScoreWidthCandidatePolicy({ widthBound: { width, quality: 1 } },
      () => layoutNativeScore(document, options))).toThrow(WidthSearchPruned)
  }
}, 60000)

it('reuses width-independent row minima across widths without reusing placed geometry', () => {
  const document = parseM3NDocument('{4/4}\nN: ' + Array(12).fill('1 2 3 4 |').join(' '))
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const run = (width: number, minimumNoteGap = 8) => {
    const timings: Record<string, number> = {}
    const layout = layoutNativeScore(document, { width, minimumNoteGap, paged: true, pageMargin: 0, layoutTask, textMeasurementCache }, timings)
    expect(renderNativePages(layout)).toEqual(renderNativePages(layoutNativeScore(document, { width, minimumNoteGap, paged: true, pageMargin: 0 })))
    return timings
  }
  expect(run(720).lineMinimumBuilds).toBeGreaterThan(0)
  const narrower = run(528)
  expect(narrower.lineMinimumCacheHits).toBeGreaterThan(0)
  expect(narrower.lineMinimumBuilds).toBeUndefined()
  expect(run(528, 16).lineMinimumBuilds).toBeGreaterThan(0)
})

it('reuses search-owned width preparation across interleaved passes', () => {
  const document = parseM3NDocument('{4/4}\nN: {lg}' + '1 2 3 4 | 5 6 7 1e | '.repeat(4) + '{/} 1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const narrowKey = {}, wideKey = {}
  const run = (width: number, geometryKey: object) => withScoreWidthCandidatePolicy({ geometryKey }, () => {
    const options = { width, paged: true, pageMargin: 0, layoutTask, textMeasurementCache }
    const measured = measureNativeLayout(document, options)
    const reference = measureNativeLayout(document, { width, paged: true, pageMargin: 0 })
    expect(measured).toEqual(reference)
    const preparation = layoutTask.preparationFor(document, options, textMeasurementCache)
    return { preparation, cache: preparation.widthCache }
  })
  const narrow = run(528, narrowKey), wide = run(720, wideKey)
  expect(wide.preparation).toBe(narrow.preparation)
  expect(wide.cache).not.toBe(narrow.cache)
  expect(run(528, narrowKey).cache).toBe(narrow.cache)
  expect(run(720, wideKey).cache).toBe(wide.cache)
  expect(run(528, {}).cache).not.toBe(narrow.cache)
  expect(run(528, narrowKey).cache).toBe(narrow.cache)
})

it('keeps measured preparation independent across gap floors and equal-measure settings', () => {
  const document = parseM3NDocument('{4/4}\nN: {inst}' + '1 2 3 4 | 5 6 7 1e | '.repeat(4) + '{/} 1^^ |||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  for (const [width, minimumNoteGap, minimumNoteGapFloor, equalMeasures] of [
    [528, 8, 0, false], [720, 16, 4, true], [534, 8, 4, false], [624, 16, 0, false], [528, 8, 0, false],
  ] as const) {
    const options = { width, minimumNoteGap, minimumNoteGapFloor, equalMeasures, paged: true, pageMargin: 0 }
    const actual = layoutNativeScore(document, { ...options, layoutTask, textMeasurementCache })
    expect(renderNativePages(actual)).toEqual(renderNativePages(layoutNativeScore(document, options)))
    actual.projection.glyphs[0]!.parenthesisLeft = -100000
    actual.projection.measures[0]!.columns[0]!.minimumStart = -100000
  }
})


it.each([false,true])('repeated width measurements preserve unplaced inputs and final geometry, equal=%s', equal => {
  const document = parseM3NDocument((equal ? '{equal-measures=true}' : '')+'{4/4}\nN: ' + '{lg}1 2 3 4{/} |{br} '.repeat(18))
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const options = {width:528,pageMargin:0,layoutTask,textMeasurementCache}
  PreparedNumberedNotationScore.measure(document,options)
  const preparation = layoutTask.preparationFor(document,options,textMeasurementCache)
  const unplaced = structuredClone(preparation.measuredProjections)
  const timings:Record<string,number> = {}
  const measured = PreparedNumberedNotationScore.measure(document,{...options,width:576},timings)
  expect(preparation.measuredProjections).toEqual(unplaced)
  const quality = structuredClone(measured.quality)
  const final = new PreparedNumberedNotationScore(document,{...options,width:576})
  const fresh = new PreparedNumberedNotationScore(document,{width:576,pageMargin:0})
  expect(final.renderPaged()).toEqual(fresh.renderPaged())
  expect(final.renderContinuous()).toEqual(fresh.renderContinuous())
  expect(measured.quality).toEqual(quality)
})


it('counts deferred geometry separately from other trials preparing in between',()=>{
  let clock=0
  class MeteredMeasurer extends DefaultTextMeasurer {
    override measureText(...args:Parameters<DefaultTextMeasurer['measureText']>) {
      clock++
      return super.measureText(...args)
    }
  }
  const now=vi.spyOn(performance,'now').mockImplementation(()=>clock)
  try {
    const document=parseM3NDocument('{title="计时"}{4/4}\nN: '+'1 2 3 4 |{br} '.repeat(12))
    const options={width:528,pageMargin:0,layoutTask:new NativeLayoutTask(),textMeasurementCache:new NumberedTextMeasurementCache(),textMeasurer:new MeteredMeasurer()}
    PreparedNumberedNotationScore.measure(document,options)
    const start=clock,timings:Record<string,number>={}
    PreparedNumberedNotationScore.measure(document,{...options,width:576},timings)
    const independent=['projectionMs','horizontalMeasureMs','lineBreakMs','horizontalQualityMs','horizontalPlacementMs','decorationsLyricsMs','verticalPaginationMs']
    expect(independent.reduce((sum,name)=>sum+(timings[name] ?? 0),0)).toBeLessThanOrEqual(clock-start)
  } finally {now.mockRestore()}
})

it('keeps measurement bounds scoped to retained tasks and final drawings',()=>{
  const document=parseM3NDocument('{4/4}\nN: '+('((1 2 3 4)) | ').repeat(12)+'1^^ |||')
  const layoutTask=new NativeLayoutTask()
  const options={width:600,pageMargin:0,layoutTask}
  for(const width of [528,600,720])withScoreWidthCandidatePolicy(exactScoreWidthPolicy,()=>{
    expect(PreparedNumberedNotationScore.measure(document,{...options,width}).pageCount).toBeGreaterThan(0)
  })
  const exact=withScoreWidthCandidatePolicy(exactScoreWidthPolicy,()=>PreparedNumberedNotationScore.measure(document,options))
  const fresh=PreparedNumberedNotationScore.measure(document,{width:600,pageMargin:0})
  expect(exact.quality).toEqual(fresh.quality)
  expect(exact.pageCount).toBe(fresh.pageCount)
  expect(new PreparedNumberedNotationScore(document,options).renderPaged())
    .toEqual(new PreparedNumberedNotationScore(document,{width:600,pageMargin:0}).renderPaged())
})

it('retains a width with sparse rows through soft occupancy costs', () => {
  const score = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(16) + '1^^ |||')
  expect(layoutNativeScore(score, {width:528,paged:true,pageMargin:0}).systems.length).toBeGreaterThan(0)
})


it('keeps measured fixed plans isolated across widths and lyrics', () => {
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  for (const lyrics of ['', '\nL: ' + '春 夏 秋 冬 '.repeat(8)]) {
    const document = parseM3NDocument('{equal-measures=true}{4/4}\nN: ' +
      '{text="轻柔"}1d# 2ee 3 4 | {br}'.repeat(8) + lyrics)
    const retained: PreparedNumberedNotationScore[] = []
    for (const width of [534, 648, 720, 534]) {
      const options = { width, pageMargin: 0 }
      const timings: Record<string, number> = {}
      const measured = PreparedNumberedNotationScore.measure(document, { ...options, layoutTask, textMeasurementCache }, timings)
      const reference = new PreparedNumberedNotationScore(document, options)
      expect(measured.quality).toEqual(reference.quality)
      expect(measured.pageCount).toBe(reference.pageCount)
      expect(measured.systemCount).toBe(reference.systemCount)
      expect(measured.continuousHeight()).toBe(reference.continuousHeight())
      expect(measured.renderPaged()).toEqual(reference.renderPaged())
      retained.push(measured)
    }
    expect(retained[0]!.renderPaged()).toEqual(retained[3]!.renderPaged())
  }
})

it('reuses fixed row bounds across different plans without sharing width or lyric context', () => {
  let hits = 0
  for (const suffix of ['', '\nL: ' + '春 夏 秋 冬 '.repeat(16), '\nB: ' + '1d 3d 5d 1 | '.repeat(16)]) {
    const document = parseM3NDocument('{4/4}\nN: ' +
      '{text="轻柔"}1d# 2ee 3 4 | {br}'.repeat(8) + '((1 2 3)) 4 | 5 6 7 1e | '.repeat(4) + suffix)
    const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
    for (const width of [534, 360, 534]) {
      const options = {width, pageMargin: 8}
      const timings: Record<string, number> = {}
      const measured = PreparedNumberedNotationScore.measure(document, {...options, layoutTask, textMeasurementCache}, timings)
      const reference = new PreparedNumberedNotationScore(document, options)
      hits += timings.fixedRowBoundCacheHits ?? 0
      expect(measured.quality).toEqual(reference.quality)
      expect(measured.pageCount).toBe(reference.pageCount)
      expect(measured.systemCount).toBe(reference.systemCount)
      expect(measured.continuousHeight()).toBe(reference.continuousHeight())
      expect(measured.renderPaged()).toEqual(reference.renderPaged())
    }
  }
  expect(hits).toBeGreaterThan(0)
})


it('materializes measured partitions once without repeating row selection, including split measures', () => {
  const document = parseM3NDocument('{title="独立布局"}{4/4}\nN: {lg}' + '((1 2 3 4 5 6 7 1e)) 2^ | '.repeat(4) + '{/}1^^ |||')
  const task = new NativeLayoutTask(), cache = new NumberedTextMeasurementCache()
  const options = { width: 320, paged: true, pageMargin: 0, wrapWidthRatio: .3, layoutTask: task, textMeasurementCache: cache }
  const measurement = measureNativeLayout(document, options)
  // Another width overwrites measurement arenas before the winner is drawn.
  measureNativeLayout(document, { ...options, width: 720 })
  const timings: Record<string, number> = {}
  const layout = materializeNativeMeasurement(document, options, measurement, timings)
  expect(timings.lineBreakTrials).toBeUndefined()
  expect(timings.layoutTrials).toBe(1)
  expect(layout.systems.some(system => system.measures.some(measure => measure.continuation))).toBe(true)
  const rendered = renderNativePages(layout)
  expect(rendered).toEqual(renderNativePages(layoutNativeScore(document, { ...options, layoutTask: undefined })))
  measureNativeLayout(document, { ...options, width: 528 })
  expect(renderNativePages(layout)).toEqual(rendered)
})


it('isolates all preparation dependencies and retains width-independent caches', () => {
  const document = parseM3NDocument('{4/4}\nN: 1 2 3 4 |')
  const task = new NativeLayoutTask()
  const cache = new NumberedTextMeasurementCache()
  const options = { width: 600, pageMargin: 0 }
  const original = task.preparationFor(document, options, cache)
  const widthCache = original.widthCache
  widthCache.fixedRowBounds.set('retained', { height: 1 } as never)
  expect(task.preparationFor(document, options, cache)).toBe(original)
  expect(task.preparationFor(document, { ...options, width: 720 }, cache)).toBe(original)
  expect(original.widthCache).not.toBe(widthCache)
  expect(original.widthCache.fixedRowBounds.size).toBe(0)
  expect(widthCache.fixedRowBounds.size).toBe(1)
  for (const variant of [{ fixedDo: true }, { transpose: 1 }, { tempoScale: 2 }, { includeBass: false }, { systemCjk: true }, { textMeasurer: new DefaultTextMeasurer() }]) {
    expect(task.preparationFor(document, { ...options, ...variant }, cache)).not.toBe(original)
  }
  expect(task.preparationFor(document, options, new NumberedTextMeasurementCache())).not.toBe(original)
  vi.spyOn(cache, 'revision', 'get').mockReturnValue(cache.revision + 1)
  expect(task.preparationFor(document, options, cache)).not.toBe(original)
})

it('completes deferred widths out of order with their captured caches and exact geometry', () => {
  const document = parseM3NDocument('{4/4}\nN: ' + '1 2 3 4 | '.repeat(4) + '1^^ |||')
  const layoutTask = new NativeLayoutTask()
  const textMeasurementCache = new NumberedTextMeasurementCache()
  const pending = [540, 720, 600].map(width => ({
    width, plan: prepareNativeMeasurement(document, { width, paged: true, pageMargin: 0, layoutTask, textMeasurementCache }),
  }))
  try {
    for (const { width, plan } of pending.reverse()) {
      const measured = plan.complete()
      const reference = measureNativeLayout(document, { width, paged: true, pageMargin: 0 })
      const { pagination: measuredPagination, ...measuredValues } = measured
      const { pagination: referencePagination, ...referenceValues } = reference
      expect(measuredValues).toEqual(referenceValues)
      const context = { pageHeight: 800, margin: 0, gap: 27, headerGap: 0 }
      expect(measuredPagination(context)).toEqual(referencePagination(context))
      const options = { width, paged: true, pageMargin: 0 }
      expect(renderNativePages(materializeNativeMeasurement(document, options, measured)))
        .toEqual(renderNativePages(materializeNativeMeasurement(document, options, reference)))
    }
  } finally { pending.forEach(({ plan }) => plan.dispose()) }
})
