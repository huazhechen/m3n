import { expect, it } from 'vitest'
import { scoreCorePageCostCanWin, scoreCorePagePlanCanWin, scoreCorePageLowerBound, scorePageFeasibility, scoreUnpositionedCoreBound } from './height-feasibility.js'
import { scorePageCost } from './quality.js'
import { scoreEnvelopeBlock } from './height-envelope.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'
import type { ScoreLineCandidate } from './line-breaking.js'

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

it('matches exhaustive full-width primitive pagination including headers, lyrics, fixed gaps and asymmetric cores', () => {
  let seed = 37
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
  const witnessCache: {ends?:number[]} = {}
  for (let trial = 0; trial < 100; trial++) {
    const count = 4 + trial % 4
    const graph: ScoreLineCandidate[][] = Array.from({ length: count }, (_, start) =>
      Array.from({ length: Math.min(3, count - start) }, (_, index) => ({ end: start + index + 1, density: .5 })))
    const blocks = graph.map(rows => new Map(rows.map(row => {
      const block: ScorePageBlock = scoreEnvelopeBlock({ coreAbove: 5 + random() * 20, coreBelow: 5 + random() * 30,
        extraAbove: random() * 20, extraBelow: random() * 20, hasLyrics: false }, 500, -9)
      block.resolvedInk = true
      block.coreGapScale = trial % 2 ? .7 : 1
      if (random() < .15) block.coreGapBefore = random() * 15
      block.gapBefore = random() < .2 ? 10 : 0
      return [row.end, block]
    })))
    const headers = [{ resolvedInk: true, height: 30, ink: [{ left: 0, right: 100, top: 0, bottom: 30 }] }]
    const blockFor = (start: number, end: number) => blocks[start]!.get(end)!
    const options = { pageHeight: 160 + random() * 120, margin: 5, gap: 20, headerGap: 17,}
    const feasible = scorePageFeasibility(graph, blockFor, headers, {...options,witnessCache})
    const restricted = graph.map(rows => rows.filter((_, index) => index === 0 || random() > .3))
    const paths = (start = 0): number[][] => start === count ? [[]] : restricted[start]!.flatMap(row =>
      paths(row.end).map(rest => [row.end, ...rest]))
    const minimumPages = Math.min(...paths().map(path => {
      let start = 0
      const music = path.map(end => { const block = blockFor(start, end); start = end; return block })
      return prepareScorePagination([...headers, ...music], { })(options).heights.length
    }))
    for (const ceiling of [1, 2, 3, 4]) expect(feasible(restricted, ceiling), String(trial)).toBe(minimumPages <= ceiling)
  }
})

it('never rejects feasible primitive layouts when only some row shapes are resolved', () => {
  let seed=79
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32}
  for(let trial=0;trial<60;trial++) {
    const count=5, graph:ScoreLineCandidate[][]=Array.from({length:count},(_,start)=>
      Array.from({length:Math.min(3,count-start)},(_,index)=>({end:start+index+1,density:.7})))
    const actual=graph.map(rows=>new Map(rows.map(row=>{
      const core={top:-6-random()*8,bottom:6+random()*10}
      const ink=[0,1,2].map(index=>({left:index*60,right:index*60+45,top:core.top-random()*20,bottom:core.bottom+random()*30}))
      return [row.end,{height:100,baseline:0,core,ink,resolvedInk:true} satisfies ScorePageBlock]
    })))
    const bounds=actual.map(rows=>new Map([...rows].map(([end,block])=>[end,random()<.6?block:
      {height:0,core:{top:0,bottom:0},ink:[],resolvedInk:false} satisfies ScorePageBlock])))
    const options={pageHeight:150,margin:0,gap:18,headerGap:15,}
    let witness:number[]=[]
    const feasible=scorePageFeasibility(graph,(start,end)=>bounds[start]!.get(end)!,[],{...options,onWitness:ends=>{witness=ends}})
    const paths=(start=0):number[][]=>start===count?[[]]:graph[start]!.flatMap(row=>paths(row.end).map(rest=>[row.end,...rest]))
    const pages=Math.min(...paths().map(path=>{
      let start=0
      return prepareScorePagination(path.map(end=>{const block=actual[start]!.get(end)!;start=end;return block}),{})(options).heights.length
    }))
    for(const ceiling of [1,2,3]) {
      const accepted=feasible(graph,ceiling)
      if(pages<=ceiling) expect(accepted).toBe(true)
      if(accepted) expect(witness.at(-1)).toBe(count)
    }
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

it('reuses fixed-prefix pagination across branches and changing ceilings without changing witnesses',()=>{
 const graph:ScoreLineCandidate[][]=Array.from({length:18},(_,start)=>
  Array.from({length:Math.min(3,18-start)},(_,slot)=>({end:start+slot+1,density:.7})))
 const blockFor=(start:number,end:number):ScorePageBlock=>({height:25+end-start,
  core:{top:-8,bottom:12},ink:[{left:0,right:100,top:-10-start%3,bottom:15+(end-start)*2}],resolvedInk:true})
 const options={pageHeight:130,margin:4,gap:20,headerGap:15,}
 for(const headers of [[],[{height:20,ink:[{left:0,right:100,top:0,bottom:20}]}]]) {
  let witness:number[]=[]
  const shared=scorePageFeasibility(graph,blockFor,headers,{...options,onWitness:ends=>{witness=ends}})
  for(const last of [12,16,18,12])for(const ceiling of [1,5,2,4,5]) {
   const restricted=graph.map((rows,start)=>start<last ? rows.slice(0,1) : rows)
   let expected:number[]=[]
   const fresh=scorePageFeasibility(graph,blockFor,headers,{...options,onWitness:ends=>{expected=ends}})
   witness=[]
   expect(shared(restricted,ceiling)).toBe(fresh(restricted,ceiling))
   expect(witness).toEqual(expected)
  }
 }
})

it('resolves only the rows of an optimistic greedy witness before expanding alternatives',()=>{
 const count=20,graph:ScoreLineCandidate[][]=Array.from({length:count},(_,start)=>
  Array.from({length:Math.min(3,count-start)},(_,i)=>({end:start+i+1,density:.7})))
 let measured=0
 const blockFor=():ScorePageBlock=>{measured++;return {height:20,core:{top:0,bottom:20},ink:[{left:0,right:100,top:0,bottom:20}]}}
 const feasible=scorePageFeasibility(graph,blockFor,[],{pageHeight:1000,margin:0,gap:10,headerGap:0})
 expect(measured).toBe(0)
 expect(feasible(graph,1)).toBe(true)
 expect(measured).toBe(7)
 expect(feasible(graph,1)).toBe(true)
 expect(measured).toBe(7)
})

it('explores alternatives when the optimistic greedy witness does not fit',()=>{
 const graph:ScoreLineCandidate[][]=[[{end:1,density:.5},{end:2,density:.8}],[{end:3,density:.8}],[],[{end:4,density:.5}]]
 const feasible=scorePageFeasibility(graph,(start,end)=>{
  const height=start===0 && end===2 ? 200 : 20
  return {height,core:{top:0,bottom:height},ink:[{left:0,right:100,top:0,bottom:height}]}
 },[],{pageHeight:100,margin:0,gap:5,headerGap:0})
 expect(feasible(graph,1)).toBe(true)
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
  let seed = 1039
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  let rejected = 0
  for (let trial = 0; trial < 100; trial++) {
    const unit = notation === 'staff' ? 10 : 12
    const core = { top: 0, bottom: unit * 4 }
    const actual: ScorePageBlock[] = [], bounds: ScorePageBlock[] = []
    for (let row = 0; row < 12; row++) {
      const top = -random() * unit * 3, bottom = core.bottom + random() * unit * 3
      const ink = [{ left: 0, right: 200, top: 0, bottom: core.bottom },
        { left: random() * 100, right: 150, top, bottom }]
      actual.push({ height: bottom - top, core, ink, resolvedInk: true })
      bounds.push({ height: bottom - top, core, lowerBoundGeometry: scoreUnpositionedCoreBound(core, { top, bottom }) })
    }
    const vertical = { minimum: unit, comfortable: unit * 1.5, maximum: unit * 2 }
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

it('retains page-per-row plans without a vertical penalty and floating-point ties', () => {
  const blocks = Array.from({ length: 2 }, () => ({ height: 40, core: { top: 0, bottom: 40 } }))
  const options = { pageHeight: 50, margin: 0, gap: 10, headerGap: 5,
    vertical: { minimum: 10, comfortable: 15, maximum: 20 }, minimumPages: 2, maximumPages: 2,
    musicRows: 2, horizontalCost: .3, maximumCost: .3 + scorePageCost(2) - Number.EPSILON }
  expect(scoreCorePageCostCanWin(blocks, options)).toBe(true)
  expect(scoreCorePageCostCanWin(blocks, { ...options, vertical: { minimum: 10, comfortable: 10, maximum: 10 } })).toBe(true)
})


it('rejects a sole-page-count plan at its required gap before preparing the suffix', () => {
  let prepared = 0
  const blocks = Array.from({ length: 40 }, () => () => {
    prepared++
    return { height: 10, core: { top: 0, bottom: 10 } }
  })
  const options = { pageHeight: 600, margin: 0, gap: 1, headerGap: 1,
    vertical: { minimum: 1, comfortable: 20, maximum: 30 }, minimumPages: 1, maximumPages: 1,
    musicRows: 40, horizontalCost: 0, maximumCost: 0 }
  expect(scoreCorePageLowerBound(blocks, options)).toBe(1)
  expect(prepared).toBe(40)
  prepared = 0
  expect(scoreCorePagePlanCanWin(blocks, options)).toBe(false)
  expect(prepared).toBeLessThan(40)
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
