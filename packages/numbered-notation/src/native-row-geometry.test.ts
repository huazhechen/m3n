import { parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { nativeAnnotationPieces, nativeAnnotationSvg } from './native-annotations.js'
import { nativeSvgInk } from './native-ink.js'
import { layoutNativeScore, NativeLayoutTask } from './native-layout.js'
import { NumberedTextMeasurementCache } from './native-measure.js'
import { nativeLayoutQuality } from './native-quality.js'
import { NativeSymbols } from './native-symbols.js'

it('publishes continuous coordinates when one numeric row exceeds a paged canvas', () => {
  const chord=Array.from({length:40},(_,index)=>String(index%7+1)).join(' ')
  const score=parseM3NDocument(`{4/4}\nN: [${chord}:h]^^ |||`)
  const result=layoutNativeScore(score,{numericLayout:true,width:528,paged:false})
  expect(result.pages).toHaveLength(1)
  expect(result.pages[0]!.systems).toEqual(result.systems)
  expect(result.pages[0]!.height).toBeGreaterThan(800)
  expect(result.projection.glyphs[0]!.y).toBeGreaterThan(800)
})

it('shares resolved lyric geometry with precise pagination', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '\nL: ' + '春 天 花 开 '.repeat(12))
  const timings: Record<string, number> = {}
  const layout = layoutNativeScore(document, { numericLayout: true, width: 558, minimumNoteGap: 8, paged: true, pageMargin: 0 }, timings)
  expect(timings.measureHeightBuilds ?? 0).toBe(0)
  for (const row of layout.systems) {
    const lane = row.lanes[0]!
    const glyphs = row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))
    const firstTier = glyphs.flatMap(g => [...(g.lyricBaselines ?? [])].filter(([index]) => index === 0).map(([, baseline]) => baseline))
    if (firstTier.length) expect(new Set(firstTier).size).toBe(1)
    expect(lane.bottom).toBeGreaterThanOrEqual(lane.lyricBottom ?? 0)
  }
  for (const system of layout.systems) for (const placed of system.relationLayout?.values() ?? []) {
    const actual = nativeSvgInk(placed.svg, layout.measurer)
    for (const key of ['left','right','top','bottom'] as const) expect(placed.ink[key]).toBeCloseTo(actual[key], 4)
  }
})

it('reuses foundational geometry across widths with fresh-task parity', () => {
  const document = parseM3NDocument('{4/4}\nN: (1 2) 3 4 | 1 2 (3 4) | 1 2 3 4 | 1 2 3 4 |\nL: 一二三四 | 五六七八 | 九十一二 | 三四五六')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const options = { numericLayout: true, paged: true, pageMargin: 0, layoutTask, textMeasurementCache }
  layoutNativeScore(document, { ...options, width: 528 })
  const timing: Record<string,number> = {}
  const cached = layoutNativeScore(document, { ...options, width: 648 }, timing)
  const fresh = layoutNativeScore(document, { ...options, width: 648, layoutTask: new NativeLayoutTask() })
  expect(timing.projectionBuilds ?? 0).toBe(0)
  expect(timing.projectionReuses).toBeGreaterThan(0)
  expect(nativeLayoutQuality(cached)).toEqual(nativeLayoutQuality(fresh))
  expect(cached.pages.length).toBe(fresh.pages.length)
})

it('numerical annotation bounds match the rendered text and frame', () => {
  const l=layoutNativeScore(parseM3NDocument('{4/4}\nN: {expression=Andante}1 2 3 4 |'), { numericLayout:true,width:528,paged:true })
  const g=l.systems[0]!.measures[0]!.columns[0]!.glyphs[0]!, painter=new NativeSymbols(l.measurer)
  for(const annotation of g.annotationLayout ?? []) {
    const pieces=nativeAnnotationPieces(annotation,l.measurer), ink=nativeSvgInk(nativeAnnotationSvg(annotation,0,painter),l.measurer)
    expect(Math.min(...pieces.map(p=>p.top))).toBeCloseTo(ink.top,4)
    expect(Math.max(...pieces.map(p=>p.bottom))).toBeCloseTo(ink.bottom,4)
  }
})

it('keeps row-cache output identical to uncached geometry evaluation', async () => {
  const { renderNativePages } = await import('./native-svg.js')
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  const { cacheNativeHorizontal, nativeHorizontalSpacing } = await import('./native-horizontal.js')
  const templates = new Map()
  const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '\nL: ' + '春 天 花 开 '.repeat(12)
  const document = parseM3NDocument(source)
  const options = {numericLayout:true,width:624,paged:true,pageMargin:0,minimumNoteGap:8}
  const cached=layoutNativeScore(document,options)
  const fresh=layoutNativeScore(document,{...options,cachePageLineGeometry:false})
  expect(cached.pages.length).toBe(fresh.pages.length)
  expect(nativeLayoutQuality(cached)).toEqual(nativeLayoutQuality(fresh))
  expect(renderNativePages(cached)).toEqual(renderNativePages(fresh))
  for(const [index, row] of cached.systems.entries()) {
    const block=cached.verticalBlocks[cached.headerBlocks.length+index]!
    expect(block.resolvedInk).toBe(true)
    for(const horizontal of [undefined,{minimumNoteGap:8,width:768}]) {
    const lower=nativeRowCoreLowerBound(row.measures,cached.measurer,horizontal)
    if(horizontal) {
      const context={...horizontal}
      cacheNativeHorizontal(context,templates)
      nativeHorizontalSpacing(row.measures,context)
      expect(nativeRowCoreLowerBound(row.measures,cached.measurer,{...horizontal},templates)).toEqual(lower)
    }
    expect(lower.core!.bottom).toBeLessThanOrEqual(block.core!.bottom-block.baseline!+1e-5)
    expect(lower.core!.top).toBeGreaterThanOrEqual(block.core!.top-block.baseline!-1e-5)
    expect(Math.max(...lower.ink!.map(p=>p.bottom))).toBeLessThanOrEqual(Math.max(...block.ink!.map(p=>p.bottom-block.baseline!))+1e-5)
    expect(Math.min(...lower.ink!.map(p=>p.top))).toBeGreaterThanOrEqual(Math.min(...block.ink!.map(p=>p.top-block.baseline!))-1e-5)
    }
  }
})


it.each([false, true])('keeps credited-stretch page bounds conservative across widths, equal=%s', async equalMeasures => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  const { nativeCoreHorizontalIsAffine } = await import('./native-horizontal.js')
  const document = parseM3NDocument('{4/4}\nN: 1# 2ee {key=G}3 4 | 5 6 7 1e |||')
  let credited = 0
  for (const width of [528, 552, 576, 600, 624, 648, 672, 696, 720]) {
    const layout = layoutNativeScore(document, { width, paged: false, numericLayout: true, minimumNoteGap: 8, equalMeasures })
    for (const [index, system] of layout.systems.entries()) {
      const horizontal = { width: 720, minimumNoteGap: 8, equalMeasures }
      if (!nativeCoreHorizontalIsAffine(system.measures, horizontal)) credited++
      const lower = nativeRowCoreLowerBound(system.measures, layout.measurer, horizontal)
      const block = layout.verticalBlocks[layout.headerBlocks.length + index]!
      expect(lower.core!.top).toBeGreaterThanOrEqual(block.core!.top - block.baseline! - 1e-7)
      expect(lower.core!.bottom).toBeLessThanOrEqual(block.core!.bottom - block.baseline! + 1e-7)
    }
  }
  expect(credited).toBeGreaterThan(0)
})

it.each([false, true])('bounds the actual fixed width without mutating source geometry, equal=%s', async equalMeasures => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  for (const lyrics of ['', '\nL: (summer) (autumn) 春 天 | 山 川 天 地']) {
    const score = parseM3NDocument('{4/4}\nN: 1d# 2ee 3 4 | 5 6 7 1e |||' + lyrics)
    score.equalMeasures = equalMeasures
    const templates = new Map()
    for (const width of [528, 606, 702, 720]) {
      const layout = layoutNativeScore(score, { numericLayout: true, width, minimumNoteGap: 8, paged: true, pageMargin: 0 })
      for (const [index, row] of layout.systems.entries()) {
        const before = row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs.map(g => [c.x, g.x, g.y])))
        expect(layout.systems).toHaveLength(1)
        const actualWidth = width - 2 * layout.margin
        const lower = nativeRowCoreLowerBound(row.measures, layout.measurer, { width: actualWidth, minimumNoteGap: 8, equalMeasures }, templates, true)
        expect(lower).toEqual(nativeRowCoreLowerBound(row.measures, layout.measurer, { width: actualWidth, minimumNoteGap: 8, equalMeasures }, undefined, true))
        const block = layout.verticalBlocks[layout.headerBlocks.length + index]!
        expect(lower.core!.top).toBeGreaterThanOrEqual(block.core!.top - block.baseline! - 1e-5)
        expect(lower.core!.bottom).toBeLessThanOrEqual(block.core!.bottom - block.baseline! + 1e-5)
        expect(row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs.map(g => [c.x, g.x, g.y])))).toEqual(before)
      }
    }
  }
})

it('keeps tuplet core witnesses conservative across widths and gap tiers', async () => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  let strengthened = 0
  for (const source of [
    '{4/4}\nN: ([123:2]) 4 5 6 | ([765:2]) 4 3 2 |||',
    '{4/4}\nN: {lg}([1ee23:2]) 4 5 6{/} | ([765:2]) 4 3 2 |||',
    '{4/4}\nN: {text=轻柔}{lg}1# 2 3 4{/} | ([123:2]) 4 5 6 |||',
  ]) for (const width of [528, 624, 720]) for (const minimumNoteGap of [8, 12, 16]) for (const equalMeasures of [false, true]) {
    const layout = layoutNativeScore(parseM3NDocument(source), { numericLayout: true, width, minimumNoteGap, equalMeasures, paged: true, pageMargin: 0 })
    expect(layout.systems).toHaveLength(1)
    const tupletsByFirst = new Map<string, typeof layout.relations>()
    for (const relation of layout.relations) if (relation.kind === 'tuplet') {
      const peers = tupletsByFirst.get(relation.first.id) ?? []
      peers.push(relation); tupletsByFirst.set(relation.first.id, peers)
    }
    const row = layout.systems[0]!, options = { width: width - 2 * layout.margin, x: layout.margin, minimumNoteGap, equalMeasures }
    const lower = nativeRowCoreLowerBound(row.measures, layout.measurer, { ...options, tupletsByFirst }, new Map(), true)
    void lower.lowerBoundGeometry
    const original = nativeRowCoreLowerBound(row.measures, layout.measurer, options, new Map(), true)
    const actual = layout.verticalBlocks[layout.headerBlocks.length]!
    expect(lower.core!.top).toBeGreaterThanOrEqual(actual.core!.top - actual.baseline! - 1e-7)
    expect(lower.core!.bottom).toBeLessThanOrEqual(actual.core!.bottom - actual.baseline! + 1e-7)
    expect(lower.core!.top).toBeLessThanOrEqual(original.core!.top)
    if (lower.core!.top < original.core!.top - 1e-5) strengthened++
  }
  expect(strengthened).toBeGreaterThan(0)
})

it('keeps lyric ink out of the optimistic musical core without dropping its page occupancy', async () => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  const music = '{4/4}\nN: 1 2 3 4 |||'
  const bounds = ['', '\nL: 春夏秋冬\nL2: 山川天地'].map(lyrics => {
    const layout = layoutNativeScore(parseM3NDocument(music + lyrics), { width: 600, minimumNoteGap: 8, paged: true })
    return nativeRowCoreLowerBound(layout.systems[0]!.measures, layout.measurer)
  })
  expect(bounds[1]!.core).toEqual(bounds[0]!.core)
  expect(bounds[1]!.height).toBeGreaterThan(bounds[0]!.height)
  expect(Math.max(...bounds[1]!.ink!.map(ink => ink.bottom))).toBeGreaterThan(bounds[1]!.core!.bottom)
})

it.each([false, true])('strengthens lyric row cores at the actual width while preserving conservative ink, equal=%s', async equalMeasures => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  let strengthened = 0
  for (const source of [
    '{4/4}\nN: 1d# 2ee 3 4 | 5 6 7 1e |||\nL: 春 夏 秋 冬 山 川 天 地\nL2: (summer) (autumn) 风 雨 日 月 星 光',
    '{4/4}\nN: {lg}1 2ee 3 4{/} | ([765:2]) 4 3 2 |||\nL: 春 夏 秋 冬 山 川 天 地',
  ]) {
    const document = parseM3NDocument(source)
    document.equalMeasures = equalMeasures
    const templatesByGap = new Map<number, import('./native-horizontal.js').NativeHorizontalTemplates>()
    for (const width of [528, 606, 702, 720]) for (const minimumNoteGap of [8, 12, 16]) {
      let templates = templatesByGap.get(minimumNoteGap)
      if (!templates) { templates = new Map(); templatesByGap.set(minimumNoteGap, templates) }
      const layout = layoutNativeScore(document, { numericLayout: true, width, minimumNoteGap, paged: true, pageMargin: 0 })
      for (const [index, row] of layout.systems.entries()) {
        const horizontal = { width: width - 2 * layout.margin, x: layout.margin, minimumNoteGap, equalMeasures }
        const original = nativeRowCoreLowerBound(row.measures, layout.measurer, { ...horizontal, width: 720 })
        const before = row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs.map(g => [c.x, g.x, g.y])))
        const lower = nativeRowCoreLowerBound(row.measures, layout.measurer, horizontal, templates, true, original)
        const reference = nativeRowCoreLowerBound(row.measures, layout.measurer, horizontal, undefined, true)
        const actual = layout.verticalBlocks[layout.headerBlocks.length + index]!, axis = actual.baseline ?? 0
        expect(lower.core!.top).toBeCloseTo(reference.core!.top, 8)
        expect(lower.core!.bottom).toBeCloseTo(reference.core!.bottom, 8)
        expect(lower.core!.top).toBeGreaterThanOrEqual(actual.core!.top - axis - 1e-7)
        expect(lower.core!.bottom).toBeLessThanOrEqual(actual.core!.bottom - axis + 1e-7)
        expect(lower.ink![0]!.top).toBeGreaterThanOrEqual(Math.min(...actual.ink!.map(p => p.top - axis)) - 1e-7)
        expect(lower.ink![0]!.bottom).toBeLessThanOrEqual(Math.max(...actual.ink!.map(p => p.bottom - axis)) + 1e-7)
        if (lower.core!.top < original.core!.top - 1e-7 || lower.core!.bottom > original.core!.bottom + 1e-7) strengthened++
        expect(row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs.map(g => [c.x, g.x, g.y])))).toEqual(before)
      }
    }
  }
  expect(strengthened).toBeGreaterThan(0)
})
