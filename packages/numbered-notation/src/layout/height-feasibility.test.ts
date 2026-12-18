import { expect, it } from 'vitest'
import { prepareScoreCorePageLowerBound, scoreTwoPageTurnCanWin, scoreCorePageCostCanWin, scoreCorePagePlanCanWin, scoreCorePageLowerBound, scoreUnpositionedCoreBound } from './height-feasibility.js'
import { scorePageCost } from './quality.js'
import { withScoreWidthCandidatePolicy } from './width-candidate-policy.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'
import { scoreVerticalSpacing, scoreReadingLayout } from './policy.js'

it('reuses a common page proof prefix across partitions and ceilings', () => {
  const ink = (top: number, bottom: number) => ({ left: 0, right: 20, top, bottom })
  const headers = [{ height: 10, ink: [ink(0, 10)] }]
  const rowAt = (start: number, end: number): ScorePageBlock => {
    const core = ink(-1, 7 + end - start)
    const shape = ink(-3 - start % 4, 9 + end % 5)
    return { height: shape.bottom - shape.top, core, ink: [core],
      lowerBoundGeometry: { top: shape.top, bottom: shape.bottom, topInk: [shape], bottomInk: [shape] } }
  }
  const options = { pageHeight: 65, margin: 2, gap: 7, headerGap: 5, directional: true, immutableBlocks: true }
  const reused = prepareScoreCorePageLowerBound(headers, options, rowAt)
  for (const ends of [[1, 4, 5, 9, 10, 12], [1, 4, 5, 8, 12], [1, 4], [2, 3, 7, 10, 12], []]) {
    const blocks = [...headers, ...ends.map((end, i) => rowAt(ends[i - 1] ?? 0, end))]
    for (const pageCeiling of [undefined, 1, 2, 0, 3, undefined]) {
      expect(reused(ends, pageCeiling)).toBe(scoreCorePageLowerBound(blocks, { ...options, pageCeiling }))
    }
  }
})

it('directional channels stay optimistic when upper and lower attachments move independently', () => {
  let seed = 853
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (let trial = 0; trial < 200; trial++) {
    const actual: ScorePageBlock[] = [], bounds: ScorePageBlock[] = []
    for (let row = 0; row < 15; row++) {
      const fixed = { left: 0, right: 100, top: -10, bottom: 10 }
      const upper = { left: random() * 80, right: 110, top: -20 - random() * 30, bottom: -16 }
      const lower = { left: random() * 80, right: 110, top: 16, bottom: 20 + random() * 30 }
      const up = random() * 70, down = random() * 70
      const ink = [fixed, { ...upper, top: upper.top - up, bottom: upper.bottom - up }, { ...lower, top: lower.top + down, bottom: lower.bottom + down }]
      actual.push({ height: 100, core: fixed, ink, resolvedInk: true })
      bounds.push({ height: 100, core: fixed, lowerBoundGeometry: {
        top: upper.top, bottom: lower.bottom, topInk: [fixed, upper], bottomInk: [fixed, lower],
      } })
    }
    const options = { pageHeight: 300 + random() * 300, margin: 10, gap: 24, headerGap: 16 }
    const pages = prepareScorePagination(actual, {})(options).heights.length
    expect(scoreCorePageLowerBound(bounds, { ...options, directional: true })).toBeLessThanOrEqual(pages)
    const lazy = bounds.map(block => () => block)
    expect(scoreCorePageLowerBound(lazy, { ...options, directional: true, pageCeiling: 1 })).toBeLessThanOrEqual(pages)
  }
})

it('core-only page floors never exceed full primitive pagination',()=>{
 let seed=473
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)
 for(let trial=0;trial<100;trial++) {
  const blocks:ScorePageBlock[]=Array.from({length:20},()=>{
   const top=-5-random()*35,bottom=5+random()*35
   return {height:bottom-top,core:{top:top+3,bottom:bottom-3},gapBefore:random()*5,coreGapScale:random()<.5 ? .7 : 1,
    ink:Array.from({length:4},()=>{const left=random()*200;return {left,right:left+10,top,bottom}})}
  })
  const options={pageHeight:180+random()*150,margin:10,gap:24,headerGap:19.2}
  const actual=prepareScorePagination(blocks,{})(options).heights.length
  expect(scoreCorePageLowerBound(blocks,options)).toBeLessThanOrEqual(actual)
 }
})

it('unpositioned peaks constrain full-width rules without inventing a peak-to-peak collision', () => {
  const core = { top: 0, bottom: 10 }
  const upper = scoreUnpositionedCoreBound(core, { top: 0, bottom: 100 })
  const lower = scoreUnpositionedCoreBound(core, { top: -100, bottom: 10 })
  const blocks = [upper, lower].map(lowerBoundGeometry => ({ height: 110, core, lowerBoundGeometry }))
  expect(scoreCorePageLowerBound(blocks, { pageHeight: 150, margin: 0, gap: 10, headerGap: 5, directional: true })).toBe(1)
})

it.each(['numbered', 'staff'] as const)('keeps full-width unpositioned music optimistic for %s at every tested core gap', notation => {
  let seed = 547
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (let trial = 0; trial < 60; trial++) {
    const actual: ScorePageBlock[] = [], bounds: ScorePageBlock[] = []
    const width = 200, unit = notation === 'staff' ? 10 : 12
    for (let row = 0; row < 12; row++) {
      const core = { top: unit, bottom: unit * 5 }
      const ink = [
        { left: 0, right: width, top: core.top, bottom: core.top + .5 },
        { left: 0, right: width, top: core.bottom - .5, bottom: core.bottom },
      ]
      for (let item = 0; item < 4; item++) {
        const left = random() * (width - 30), top = core.top - random() * unit * 4
        ink.push({ left, right: left + 5 + random() * 25, top, bottom: core.bottom + random() * unit * 4 })
      }
      const top = Math.min(...ink.map(piece => piece.top)), bottom = Math.max(...ink.map(piece => piece.bottom))
      actual.push({ height: bottom - top, core, ink, resolvedInk: true })
      bounds.push({ height: bottom - top, core, lowerBoundGeometry: scoreUnpositionedCoreBound(core, { top, bottom }) })
    }
    for (const gap of [unit, unit * 1.5, unit * 2]) {
      const options = { pageHeight: 260 + trial * 3, margin: 5, gap, headerGap: gap * 2 / 3 }
      const exact = prepareScorePagination(actual, {})(options).heights.length
      expect(scoreCorePageLowerBound(bounds, { ...options, directional: true })).toBeLessThanOrEqual(exact)
    }
  }
})


it('does not compare an abstract unpositioned peak with a physically placed peak', () => {
  const core = { top: 0, bottom: 10 }
  const upper = { height: 100, core, lowerBoundGeometry: scoreUnpositionedCoreBound(core, { top: 0, bottom: 100 }) }
  const actual = { height: 110, core, ink: [
    { left: 0, right: 200, top: 0, bottom: 10 },
    { left: 1, right: 2, top: -100, bottom: -90 },
  ], resolvedInk: true }
  // The lower physical peak can be disjoint from the unknown upper one.
  expect(scoreCorePageLowerBound([upper, actual], { pageHeight: 150, margin: 0, gap: 10,
    headerGap: 5, directional: true })).toBe(1)
})

it.each(['numbered', 'staff'] as const)('never rejects a winning %s plan when inverting its vertical-cost budget', notation => {
  for (const compact of [false, true]) withScoreWidthCandidatePolicy(scoreReadingLayout(compact), () => {
    let seed = 1039
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    let rejected = 0
    for (let trial = 0; trial < 100; trial++) {
      const vertical = scoreVerticalSpacing(notation), unit = vertical.minimum
      const core = { top: 0, bottom: unit * 4 }
      const actual: ScorePageBlock[] = [], bounds: ScorePageBlock[] = []
      for (let row = 0; row < 12; row++) {
        const top = -random() * unit * 3, bottom = core.bottom + random() * unit * 3
        const ink = [{ left: 0, right: 200, top: 0, bottom: core.bottom },
          { left: random() * 100, right: 150, top, bottom }]
        actual.push({ height: bottom - top, core, ink, resolvedInk: true })
        bounds.push({ height: bottom - top, core, lowerBoundGeometry: scoreUnpositionedCoreBound(core, { top, bottom }) })
      }
      const options = { pageHeight: 280 + random() * 500, margin: 5, gap: unit, headerGap: unit * 2 / 3, vertical }
      const exact = prepareScorePagination(actual)(options)
      const horizontalCost = random(), exactCost = horizontalCost + scorePageCost(exact.heights.length) + exact.verticalCost!
      const minimumPages = scoreCorePageLowerBound(bounds, { ...options, directional: true })
      for (const maximumCost of [exactCost, exactCost + .01, exactCost - .1, 0, Infinity]) {
        const accepted = scoreCorePageCostCanWin(bounds, { ...options, directional: true, minimumPages,
          maximumPages: exact.heights.length + 1, musicRows: actual.length, horizontalCost, maximumCost })
        for (const maximumPages of [exact.heights.length, exact.heights.length + 1]) {
          const planned = scoreCorePagePlanCanWin(bounds, { ...options, directional: true, minimumPages,
            maximumPages, musicRows: actual.length, horizontalCost, maximumCost })
          if (maximumCost >= exactCost) expect(planned).toBe(true)
          if (!planned) expect(exactCost).toBeGreaterThan(maximumCost)
        }
        if (maximumCost >= exactCost) expect(accepted).toBe(true)
        if (!accepted) { expect(exactCost).toBeGreaterThan(maximumCost); rejected++ }
      }
    }
    expect(rejected).toBeGreaterThan(0)
  })
})

it('retains page-per-row plans without a vertical penalty and floating-point ties', () => {
  const blocks = Array.from({ length: 2 }, () => ({ height: 40, core: { top: 0, bottom: 40 } }))
  const options = { pageHeight: 50, margin: 0, gap: 10, headerGap: 5,
    vertical: { minimum: 10, comfortable: 15, maximum: 20 }, minimumPages: 2, maximumPages: 2,
    musicRows: 2, horizontalCost: .3, maximumCost: .3 + scorePageCost(2) - Number.EPSILON }
  expect(scoreCorePageCostCanWin(blocks, options)).toBe(true)
  expect(scoreCorePageCostCanWin(blocks, { ...options, vertical: { minimum: 10, comfortable: 10, maximum: 10 } })).toBe(true)
})

it('uses physical page proofs without pricing visual ink before resolution', () => {
  const blocks = Array.from({ length: 5 }, () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 100, top: 0, bottom: 10 }] }))
  const options = { pageHeight: 100, margin: 0, gap: 1, headerGap: 1,
    vertical: { minimum: 1, comfortable: 20, maximum: 30 }, minimumPages: 1, maximumPages: 1,
    musicRows: blocks.length, horizontalCost: 0, maximumCost: .04 }
  const exact = prepareScorePagination(blocks)(options)
  expect(exact.coreGaps[0]).toBeCloseTo(12.5, 5)
  expect(exact.verticalCost).toBe(0)
  for (const maximumCost of [.16, .4, 1]) {
    expect(scoreCorePageCostCanWin(blocks, { ...options, maximumCost })).toBe(true)
    expect(scoreCorePagePlanCanWin(blocks, { ...options, maximumCost })).toBe(true)
  }
  expect(scoreCorePagePlanCanWin(blocks, { ...options, maximumCost: .15 })).toBe(true)
})


it('keeps lazy row preparation governed by physical page proofs', () => {
  let prepared = 0
  const blocks = Array.from({ length: 40 }, () => () => {
    prepared++
    return { height: 10, core: { top: 0, bottom: 10 } }
  })
  const options = { pageHeight: 600, margin: 0, gap: 1, headerGap: 1,
    vertical: { minimum: 1, comfortable: 20, maximum: 30 }, minimumPages: 1, maximumPages: 1,
    musicRows: 40, horizontalCost: 0, maximumCost: 0 }
  expect(scoreCorePageLowerBound(blocks, options)).toBe(1)
  expect(prepared).toBeGreaterThanOrEqual(40)
  prepared = 0
  expect(scoreCorePagePlanCanWin(blocks, options)).toBe(true)
  expect(prepared).toBeGreaterThanOrEqual(40)
})

it('combines independent physical and unpositioned proofs without crossing their coordinate spaces', () => {
  let seed = 9127, strengthened = 0
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  for (let trial = 0; trial < 80; trial++) {
    const actual: ScorePageBlock[] = [], primary: ScorePageBlock[] = [], additional: ScorePageBlock[] = []
    for (let row = 0; row < 12; row++) {
      const axis = row % 3 * 7, extraAxis = axis + 11
      const core = { top: axis - 10, bottom: axis + 10 }
      const rule = { left: 0, right: 100, ...core }
      const upper = { left: random() * 80, right: 100, top: axis - 10 - random() * 35, bottom: axis - 10 }
      const lower = { left: random() * 80, right: 100, top: axis + 10, bottom: axis + 10 + random() * 35 }
      const ink = [rule, upper, lower]
      actual.push({ height: lower.bottom - upper.top, baseline: axis, core, ink })
      const subset = row % 2 ? [rule, upper] : [rule, lower]
      primary.push({ height: lower.bottom - upper.top, baseline: axis, core,
        lowerBoundGeometry: { top: Math.min(...subset.map(p => p.top)), bottom: Math.max(...subset.map(p => p.bottom)), topInk: subset, bottomInk: subset } })
      additional.push({ height: lower.bottom - upper.top, baseline: extraAxis, core: { top: extraAxis - 10, bottom: extraAxis + 10 },
        lowerBoundGeometry: scoreUnpositionedCoreBound({ top: extraAxis - 10, bottom: extraAxis + 10 },
          { top: upper.top - axis + extraAxis, bottom: lower.bottom - axis + extraAxis }) })
    }
    for (const pageHeight of [170, 240, 400]) {
      const options = { pageHeight, margin: 10, gap: 15, headerGap: 10, directional: true }
      const combined = scoreCorePageLowerBound(primary, { ...options, additionalBounds: additional })
      expect(scoreCorePageLowerBound(primary, { ...options, additionalBounds: additional, immutableBlocks: true })).toBe(combined)
      expect(scoreCorePageLowerBound(primary, { ...options, directional: false, immutableBlocks: true }))
        .toBe(scoreCorePageLowerBound(primary, { ...options, directional: false }))
      const physical = scoreCorePageLowerBound(primary, options)
      const semantic = scoreCorePageLowerBound(additional, options)
      const exact = prepareScorePagination(actual)(options).heights.length
      expect(combined).toBeLessThanOrEqual(exact)
      expect(combined).toBeGreaterThanOrEqual(physical)
      if (combined > physical && combined > semantic) strengthened++
      expect(scoreCorePageLowerBound(primary, { ...options, additionalBounds: additional, pageCeiling: 1 })).toBeLessThanOrEqual(combined)
    }
  }
  expect(strengthened).toBeGreaterThan(0)
})

it('reads current geometry when an immutable proof cache is bypassed', () => {
  const ink = { left: 0, right: 100, top: 0, bottom: 20 }
  const block = { height: 20, core: { top: 0, bottom: 20 }, ink: [ink], resolvedInk: true }
  const options = { pageHeight: 100, margin: 0, gap: 12, headerGap: 8, directional: true }
  expect(scoreCorePageLowerBound([block, block], { ...options, immutableBlocks: true })).toBe(1)
  ink.bottom = 120
  expect(scoreCorePageLowerBound([block, block], options)).toBe(Infinity)
})

it('reads core coordinates strengthened by a lazy directional proof', () => {
  const core = { top: 0, bottom: 10 }
  const ink = [{ left: 0, right: 10, top: -20, bottom: 10 }]
  const block = {
    height: 30, core, ink,
    get lowerBoundGeometry() {
      core.top = -20
      return { top: -20, bottom: 10, topInk: [], bottomInk: [] }
    },
  }
  const rows = [block, block]
  const options = { pageHeight: 50, margin: 0, gap: 5, headerGap: 5, immutableBlocks: true }
  expect(scoreCorePageLowerBound(rows, options)).toBe(1)
  expect(scoreCorePageLowerBound(rows, { ...options, directional: true })).toBe(2)
  expect(scoreCorePageLowerBound(rows, options)).toBe(2)
})

it('resolves each immutable row at most once while checking two-page cuts', () => {
  const calls = new Array<number>(12).fill(0)
  const sources = calls.map((_, index) => () => {
    calls[index]++
    return { height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 100, top: 0, bottom: 10 }] }
  })
  const options = { pageHeight: 70, margin: 0, gap: 12, headerGap: 8, immutableBlocks: true }
  expect(scoreTwoPageTurnCanWin(sources, options, sources.length, () => 0, 0, 10)).toBe(false)
  expect(calls.filter(Boolean).length).toBeGreaterThan(1)
  expect(Math.max(...calls)).toBe(1)
})

it('checks shorter prefixes after a two-page cut overflows', () => {
  const sources = [20, 20, 20, 5, 5, 5, 5, 5].map(height => ({
    height, core: { top: 0, bottom: height }, ink: [{ left: 0, right: 100, top: 0, bottom: height }],
  }))
  const options = { pageHeight: 50, margin: 0, gap: 0, headerGap: 0, immutableBlocks: true }
  const maximum = scorePageCost(2)
  expect(scoreTwoPageTurnCanWin(sources, options, sources.length, cut => cut >= 3 ? 0 : 1, 0, maximum)).toBe(false)
  expect(scoreTwoPageTurnCanWin(sources, options, sources.length, cut => cut >= 2 ? 0 : 1, 0, maximum)).toBe(true)
})

it('keeps captured geometry bounds independent of reading mode', () => {
  const blocks = Array.from({ length: 5 }, () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 100, top: 0, bottom: 10 }] }))
  const options = { pageHeight: 100, margin: 0, gap: 1, headerGap: 1,
    vertical: { minimum: 1, comfortable: 20, maximum: 30 }, minimumPages: 1, maximumPages: 1,
    musicRows: blocks.length, horizontalCost: 0, maximumCost: 0 }
  expect(scoreCorePagePlanCanWin(blocks, options)).toBe(true)
  const cost = prepareScorePagination(blocks)(options).verticalCost
  for (const compact of [false, true]) withScoreWidthCandidatePolicy(scoreReadingLayout(compact), () => {
    expect(prepareScorePagination(blocks)(options).verticalCost).toBe(cost)
    expect(cost).toBe(0)
    expect(scoreCorePageCostCanWin(blocks, options)).toBe(true)
    expect(scoreCorePagePlanCanWin(blocks, options)).toBe(true)
    expect(scoreCorePageCostCanWin(blocks, { ...options, horizontalCost: .1 })).toBe(false)
    expect(scoreCorePagePlanCanWin(blocks, { ...options, pageHeight: 45 })).toBe(false)
  })
  expect(scoreCorePagePlanCanWin(blocks, options)).toBe(true)
})

it('requires an affordable cut with room for both pages, including a header-only fallback', () => {
  const rows = Array.from({ length: 4 }, () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 1, top: 0, bottom: 10 }] }))
  const options = { pageHeight: 24, margin: 0, gap: 4, headerGap: 4 }
  const turn = (i: number) => i === 2 ? .25 : 0
  expect(scoreTwoPageTurnCanWin(rows, options, 4, turn, 0, scorePageCost(2) + .24)).toBe(false)
  expect(scoreTwoPageTurnCanWin(rows, options, 4, turn, 0, scorePageCost(2) + .25)).toBe(true)
  expect(scoreTwoPageTurnCanWin([{ height: 24, ink: [{ left: 0, right: 1, top: 0, bottom: 24 }] }, ...rows.slice(2)],
    options, 2, turn, 0, scorePageCost(2))).toBe(true)
})

it('charges turns while leaving visual compression to exact ink scoring', () => {
  const rows = Array.from({ length: 4 }, () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 1, top: 0, bottom: 10 }] }))
  const options = { pageHeight: 32, margin: 0, gap: 12, headerGap: 8,
    vertical: { minimum: 12, comfortable: 24, maximum: 36 } }
  const possible = (budget: number, layers: number) => scoreTwoPageTurnCanWin(rows, options, 4,
    () => .25, 0, scorePageCost(2) + budget, layers)
  expect(possible(1, 0)).toBe(true)
  expect(possible(1.25, 0)).toBe(true)
  expect(possible(.5, 1)).toBe(true)
})
