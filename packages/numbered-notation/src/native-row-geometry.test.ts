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
  const result=layoutNativeScore(score,{width:528,paged:false})
  expect(result.pages).toHaveLength(1)
  expect(result.pages[0]!.systems).toEqual(result.systems)
  expect(result.pages[0]!.height).toBeGreaterThan(800)
  expect(result.projection.glyphs[0]!.y).toBeGreaterThan(800)
})

it('shares resolved lyric geometry with precise pagination', () => {
  const document = parseM3NDocument("{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '\nL: ' + '春 天 花 开 '.repeat(12))
  const timings: Record<string, number> = {}
  const layout = layoutNativeScore(document, { width: 558, minimumNoteGap: 8, paged: true, pageMargin: 0 }, timings)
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
  const options = { paged: true, pageMargin: 0, layoutTask, textMeasurementCache }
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
  const l=layoutNativeScore(parseM3NDocument('{4/4}\nN: {expression="Andante"}1 2 3 4 |'), { width:528,paged:true })
  const g=l.systems[0]!.measures[0]!.columns[0]!.glyphs[0]!, painter=new NativeSymbols(l.measurer)
  for(const annotation of g.annotationLayout ?? []) {
    const pieces=nativeAnnotationPieces(annotation,l.measurer), ink=nativeSvgInk(nativeAnnotationSvg(annotation,0,painter),l.measurer)
    expect(Math.min(...pieces.map(p=>p.top))).toBeCloseTo(ink.top,4)
    expect(Math.max(...pieces.map(p=>p.bottom))).toBeCloseTo(ink.bottom,4)
  }
})

it('keeps core lower bounds below exact row geometry', async () => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  const { cacheNativeHorizontal, nativeHorizontalSpacing } = await import('./native-horizontal.js')
  const templates = new Map()
  const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(12) + '\nL: ' + '春 天 花 开 '.repeat(12)
  const document = parseM3NDocument(source)
  const options = {width:624,paged:true,pageMargin:0,minimumNoteGap:8}
  const cached=layoutNativeScore(document,options)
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
  for (const width of [528, 624, 720]) {
    const layout = layoutNativeScore(document, { width, paged: false, minimumNoteGap: 8, equalMeasures })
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
    for (const width of [528, 606, 720]) {
      const layout = layoutNativeScore(score, { width, minimumNoteGap: 8, paged: true, pageMargin: 0 })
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

it('keeps tuplet core witnesses conservative across widths and spacing floors', async () => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  let strengthened = 0
  const sources = [
    '{4/4}\nN: ([123:2]) 4 5 6 | ([765:2]) 4 3 2 |||',
    '{4/4}\nN: {lg}([1ee23:2]) 4 5 6{/} | ([765:2]) 4 3 2 |||',
    '{4/4}\nN: {text="轻柔"}{lg}1# 2 3 4{/} | ([123:2]) 4 5 6 |||',
  ]
  // Each fixture meets each width and spacing floor, and each width meets each floor.
  // Run each pair with and without equal measures.
  const widths = [528, 624, 720], gaps = [8, 12, 16]
  for (const [index, source] of sources.entries()) for (const [column, width] of widths.entries()) for (const equalMeasures of [false, true]) {
    const minimumNoteGap = gaps[(index + column) % gaps.length]!
    const layout = layoutNativeScore(parseM3NDocument(source), { width, minimumNoteGap, equalMeasures, paged: true, pageMargin: 0 })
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
    for (const minimumNoteGap of [8, 12, 16]) for (const width of minimumNoteGap === 12 ? [528, 606, 720] : [528, 720]) {
      let templates = templatesByGap.get(minimumNoteGap)
      if (!templates) { templates = new Map(); templatesByGap.set(minimumNoteGap, templates) }
      const layout = layoutNativeScore(document, { width, minimumNoteGap, paged: true, pageMargin: 0 })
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


it.each([false, true])('uses contained physical lyric witnesses for conservative multirow pagination, equal=%s', async equalMeasures => {
  const { nativeRowCoreLowerBound } = await import('./native-row-geometry.js')
  const { scorePageCollision, scorePageDistance } = await import('./layout/page-collision.js')
  const { scoreCorePageLowerBound } = await import('./layout/height-feasibility.js')
  const { prepareScorePagination } = await import('./layout/pagination.js')
  const sources = [
    '{4/4}\nN: (1d# 2ee) 3 4 | {br}5 6 7 1e | {br}([765:2]) 4 3 2 |||\nL: (春夏) 秋 冬 山 川 天 地 风 雨 日 月 星\nL2: _ _ 花 开 _ _ 明 月 _ _ _ 光',
    '{4/4}\nN: 1 2 3 4 | {br}5 6 7 1e | {br}4 3 2 1 |||\nL: Blue twin-kle sky bright morn-ing sun spring sum-mer wind\nL2: _ _ _ _ _ _ _ _ 晨 光 山 川\nB: 1d 3d 5d 1 | 5d 7d 2 5 | 1d 3d 5d 1 |||',
  ]
  sources.push('{4/4}\nN: ||: 1 2 3 4 | 5 6 7 1e | {br}1 2 3 4 | 5 6 7 1e | {br}1h :|||{x2}\nL1: 春 夏 秋 冬 山 川 天 地 春 夏 秋 冬 山 川 天 地 光\nL2: 风 雨 日 月 星 花 草 木 风 雨 日 月 星 花 草 木 明')
  let witnesses = 0, improved = 0, shortened = 0
  // Cover every width/gap/margin pair without engraving the same row family for
  // every triple; page heights and vertical gaps still cover the complete grid.
  for (const [sourceIndex, source] of sources.entries()) for (const [widthIndex, width] of [528, 624, 720].entries()) for (const minimumNoteGap of [8, 16]) {
    const pageMargin = (sourceIndex + widthIndex + Number(minimumNoteGap === 16)) % 2 ? 24 : 0
    const document = parseM3NDocument(source)
    document.equalMeasures = equalMeasures
    const layout = layoutNativeScore(document, { width, minimumNoteGap, paged: true, pageMargin })
    expect(layout.systems.length).toBeGreaterThanOrEqual(3)
    const actual = layout.verticalBlocks.slice(layout.headerBlocks.length)
    const sorted = (ink: readonly import('./native-ink.js').NativeInk[]) => [...ink].sort((a,b) => a.left - b.left)
    const normalized = actual.map(block => sorted(block.ink!.map(piece => ({ ...piece, top: piece.top - block.baseline!, bottom: piece.bottom - block.baseline! }))))
    const bounds = layout.systems.map((row, index) => {
      const x = layout.margin, rowWidth = row.measures.at(-1)!.end - x
      if (rowWidth < width - 2 * layout.margin - 1e-6) shortened++
      const horizontal = { x, width: rowWidth, minimumNoteGap, equalMeasures }
      const floor = nativeRowCoreLowerBound(row.measures, layout.measurer, { ...horizontal, width: 720 })
      const bound = nativeRowCoreLowerBound(row.measures, layout.measurer, horizontal, new Map(), true, floor)
      const proof = bound.lowerBoundGeometry!
      expect(proof).toBeDefined()
      expect(bound.lowerBoundGeometry).toBe(proof)
      expect(proof.coordinateSpace).toBeUndefined()
      for (const witness of [...proof.topInk, ...proof.bottomInk]) {
        witnesses++
        expect(normalized[index]!.some(piece => piece.left <= witness.left + 1e-8 && piece.right >= witness.right - 1e-8
          && piece.top <= witness.top && piece.bottom >= witness.bottom), JSON.stringify({width,minimumNoteGap,pageMargin,index,witness})).toBe(true)
      }
      return bound
    })
    for (let index = 1; index < bounds.length; index++) {
      const upper = bounds[index - 1]!, lower = bounds[index]!
      const pair = scorePageCollision({ ink: sorted(upper.lowerBoundGeometry!.bottomInk) }, { ink: sorted(lower.lowerBoundGeometry!.topInk) })
      const exact = scorePageCollision({ ink: normalized[index - 1]! }, { ink: normalized[index]! })
      expect(pair.collision).toBeLessThanOrEqual(exact.collision + 1e-8)
      for (const gap of [12, 24, 48]) {
        const core = upper.core!.bottom - lower.core!.top + gap
        const distance = scorePageDistance(pair, gap, core)
        expect(distance).toBeLessThanOrEqual(scorePageDistance(exact, gap,
          actual[index - 1]!.core!.bottom - actual[index - 1]!.baseline! - actual[index]!.core!.top + actual[index]!.baseline! + gap) + 1e-7)
        if (distance > core + 1e-6) improved++
      }
    }
    const paginate = prepareScorePagination(actual)
    for (const pageHeight of [200, 300, 450, 700]) for (const gap of [12, 24, 48]) {
      const options = { pageHeight, margin: pageMargin, gap, headerGap: 16 }
      // These capacities all accommodate an individual synthetic row.
      if (actual.some(block => Math.max(...block.ink!.map(p => p.bottom)) - Math.min(...block.ink!.map(p => p.top)) > pageHeight - 2 * pageMargin)) continue
      const exactPages = paginate(options).heights.length
      expect(scoreCorePageLowerBound(bounds, { ...options, directional: true })).toBeLessThanOrEqual(exactPages)
    }
  }
  expect(witnesses).toBeGreaterThan(100)
  expect(improved).toBeGreaterThan(0)
  expect(shortened).toBeGreaterThan(0)
})


it('keeps annotation-only and placeholder lyric witnesses inside their real ink', async () => {
  const { nativeRowCoreLowerBound, nativeRowGeometry } = await import('./native-row-geometry.js')
  const { placeNativeLyrics } = await import('./native-lyrics.js')
  const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||\nL: 春 夏 秋 冬\nL2: 山 川 天 地'),
    { width: 624, minimumNoteGap: 8, paged: true, pageMargin: 24 })
  const row = layout.systems[0]!, glyphs = row.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))
  glyphs[0]!.lyrics.set(0, { texts: [''], annotation: '1.2.' })
  glyphs[1]!.lyrics.set(0, { texts: ['\u200B'] })
  glyphs[2]!.lyrics.delete(0)
  glyphs[3]!.lyrics.get(0)!.underlined = true
  placeNativeLyrics(row, row.lanes[0]!, layout.measurer)
  const actual = nativeRowGeometry(row, layout.measurer, layout.margin)
  const floor = nativeRowCoreLowerBound(row.measures, layout.measurer)
  const lower = nativeRowCoreLowerBound(row.measures, layout.measurer,
    { x: layout.margin, width: 624 - 2 * layout.margin, minimumNoteGap: 8 }, new Map(), true, floor)
  const proof = lower.lowerBoundGeometry!
  expect(proof.bottomInk).toHaveLength(6)
  for (const witness of [...proof.topInk, ...proof.bottomInk]) {
    expect(actual.ink!.some(piece => piece.left <= witness.left + 1e-8 && piece.right >= witness.right - 1e-8
      && piece.top - actual.baseline! <= witness.top && piece.bottom - actual.baseline! >= witness.bottom)).toBe(true)
  }
})

it('keeps prepared tuplet endpoints exact across coordinates and replacement indices', async () => {
  const { nativeRowDirectionalProof } = await import('./native-row-proof.js')
  const { nativeCoreInkBox } = await import('./native-core.js')
  const score = parseM3NDocument('{4/4}\nN: [1 2ee 3:2] [4 5 6:2] | [7 1e 2e:2] [3e 4e 5e:2] |||')
  const layout = layoutNativeScore(score, { width: 1000, paged: false })
  expect(layout.systems).toHaveLength(1)
  const system = layout.systems[0]!
  const tuplets = system.relations.filter(relation => relation.kind === 'tuplet')
  expect(tuplets).toHaveLength(4)
  const all = new Map(tuplets.map(relation => [relation.first.id, [relation]]))
  const single = new Map([[tuplets[0]!.first.id, [tuplets[0]!]]])
  const columns = system.measures.flatMap((measure, measureIndex) => measure.columns.map((column, columnIndex) => {
    const ink = nativeCoreInkBox(column.glyphs.flatMap(glyph => glyph.coreInk ?? []))
    return { measure: measureIndex, column: columnIndex, ...ink }
  }))
  const stencil = { lane: 'melody', top: -40, bottom: 12, columns }
  const core = { top: -12, bottom: 0 }, edge = { top: -40, bottom: 12 }
  for (const width of [320, 624, 720]) for (const origin of [-.125, 0, 12.3456789]) {
    const xs = columns.map((_, index) => (index + 1) * width / (columns.length + 1))
    const frame = { origin, start: origin, end: origin + width, pageWidth: width + origin, margin: 0 }
    for (const index of [all, single, new Map(), undefined, all]) {
      const fresh = { ...stencil, columns: columns.map(column => ({ ...column })) }
      const expected = nativeRowDirectionalProof(system.measures, fresh, xs, core, edge, frame, layout.measurer, index)
      for (let query = 0; query < 2; query++)
        expect(nativeRowDirectionalProof(system.measures, stencil, xs, core, edge, frame, layout.measurer, index)).toEqual(expected)
    }
    const withTuplets = nativeRowDirectionalProof(system.measures, stencil, xs, core, edge, frame, layout.measurer, all)
    const withoutTuplets = nativeRowDirectionalProof(system.measures, stencil, xs, core, edge, frame, layout.measurer)
    expect(withTuplets.geometry.topInk.length).toBeGreaterThan(withoutTuplets.geometry.topInk.length)
  }
})
