import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { applyScorePairGap, cacheScoreMinimumSpacing, solveScoreSpacing, solveScoreMinimumSpacing, type SpacingCell, type SpacingColumn } from './layout/spacing.js'
const cell = (lane = 'melody', overrides: Partial<SpacingCell> = {}): SpacingCell => ({ lane, left: 5, right: 5, before: 6, after: 6, ...overrides })
it('reuses minimum-spacing preparation with exact parity across widths and edge policies', () => {
  let seed=7823
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
  for(let trial=0;trial<80;trial++) {
    const columns:SpacingColumn[]=Array.from({length:2+trial%13},()=>({cells:[cell('melody',{left:random()*20,right:random()*20,beforeStretch:random(),afterStretch:random()}),
      ...(random()<.5 ? [cell('lyric',{sparse:true,left:random()*30,right:random()*30,beforeStretch:0,afterStretch:0})] : [])]}))
    if(trial%3===0)columns[0]!.fixedAfter=27.321
    const fresh=structuredClone(columns)
    cacheScoreMinimumSpacing(columns)
    for(const edges of [{},{left:true},{right:true},{left:true,right:true}])for(const width of [528,648,768,600,20]) {
      expect(solveScoreMinimumSpacing(columns,width,true,edges)).toEqual(solveScoreMinimumSpacing(fresh,width,true,edges))
    }
  }
})
it('keeps single-voice minimum probes identical to duplicate simultaneous constraints', () => {
  let seed = 9137
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32)
  for (let trial = 0; trial < 500; trial++) {
    const columns = Array.from({ length: 1 + trial % 47 }, (_, index) => ({ cells: [cell('music', {
      left: index % 11 ? random() * 50 : -0, right: random() * 30,
      before: random() * 5, after: random() * 5,
      beforeStretch: trial % 3 ? random() * 2 : undefined, afterStretch: trial % 5 ? random() * 2 : 0,
      placeholderLeft: 90, placeholderRight: 90,
    })] }))
    // Identical simultaneous voices must impose exactly the same constraints.
    // Two lanes exercise the general path, including its arithmetic order.
    const simultaneous = columns.map(column => ({ cells: [column.cells[0]!, { ...column.cells[0]!, lane: 'duplicate' }] }))
    for (const edges of [{}, { left: true }, { right: true }, { left: true, right: true }]) {
      for (const solve of [solveScoreSpacing, solveScoreMinimumSpacing]) {
        assert.deepEqual(solve(columns, Infinity, true, edges), solve(simultaneous, Infinity, true, edges))
        assert.deepEqual(solve(columns, 100, false, edges), solve(simultaneous, 100, false, edges))
      }
    }
  }
})
describe('native spacing constraints', () => {
  it('lets lyric prefixes use space under bars while retaining lyric clearance across empty slots', () => {
    const lyric = (left: number, right: number) => cell('lyric', { sparse: true, left, right, before: 0, after: 0, beforeStretch: 0, afterStretch: 0 })
    const music = () => cell('melody', { left: 5, right: 5, before: 0, after: 0 })
    const columns = [{ cells: [music(), lyric(8, 8)] }, { cells: [music()] }, { cells: [music(), lyric(30, 8)] }]
    const solved = solveScoreSpacing(columns)
    expect(solved.positions).toEqual([8, 18, 46])
    // The prefix can reach left of the intervening bar at x=18.
    expect(solved.positions[2]! - 30).toBeLessThan(solved.positions[1]!)
    // Both lyric boxes retain their complete visible ink.
    expect(solved.positions[2]! - 30).toBe(solved.positions[0]! + 8)
    for (const width of [solved.minimumWidth, 200]) {
      const filled = solveScoreSpacing(columns, width, true)
      expect(filled.positions[2]! - 30).toBeGreaterThanOrEqual(filled.positions[0]! + 8)
      expect(filled.positions[0]! - 8).toBeGreaterThanOrEqual(0)
      expect(filled.positions[2]! + 8).toBeLessThanOrEqual(width)
    }
  })
  it('preserves sparse lyric ink inside a rigid music group and after a trailing empty slot', () => {
    const music = () => cell('melody', { left: 5, right: 5, before: 0, after: 0 })
    const lyric = cell('lyric', { sparse: true, left: 30, right: 40, before: 0, after: 0, beforeStretch: 0, afterStretch: 0 })
    const columns = [{ cells: [music()], fixedAfter: 10 }, { cells: [music(), lyric] }, { cells: [music()] }]
    const solved = solveScoreSpacing(columns, 100, true)
    expect(solved.positions[1]! - solved.positions[0]!).toBe(10)
    expect(solved.positions[1]! - 30).toBeGreaterThanOrEqual(0)
    expect(solved.positions[1]! + 40).toBeLessThanOrEqual(100)
    expect(solved.positions[2]! + 5).toBeLessThanOrEqual(100)
  })
  it('retains each side clearance in unconstrained layout', () => {
    expect(solveScoreSpacing([{cells:[cell()]},{cells:[cell()]},{cells:[cell()]}])).toEqual({positions:[11,33,55],minimumWidth:66,stretchWeight:2})
  })
  it('spreads surplus equally across free columns and keeps outer ink flush', () => {
    expect(solveScoreSpacing(Array.from({length:3},()=>({cells:[cell()]})),100,true).positions).toEqual([5,50,95])
  })
  it('allocates positive surplus by beam weights and preserves rigid offsets', () => {
    const columns = [
      { cells: [cell()], fixedAfter: 10 },
      { cells: [cell('melody', { afterStretch: .5 })] },
      { cells: [cell('melody', { beforeStretch: .5 })] },
      { cells: [cell()] },
    ]
    const minimum = solveScoreSpacing(columns).positions
    const filled = solveScoreSpacing(columns, 200, true).positions
    const growth = (i: number) => filled[i + 1]! - filled[i]! - minimum[i + 1]! + minimum[i]!
    expect(filled[1]! - filled[0]!).toBe(10)
    expect(growth(1) / growth(2)).toBeCloseTo(.5, 10)
    expect(filled[0]).toBe(5)
    expect(filled.at(-1)).toBe(195)
  })
  it('uses the largest voice weight for a shared gap', () => {
    const columns = [
      { cells: [cell('melody', { afterStretch: .5 }), cell('bass')] },
      { cells: [cell('melody', { beforeStretch: .5 }), cell('bass')] },
      { cells: [cell(), cell('bass')] },
    ]
    expect(solveScoreSpacing(columns, 100, true).positions).toEqual([5, 50, 95])
  })
  it('does not invent neutral stretch weights for absent voices', () => {
    const slow = (lane = 'melody') => cell(lane, { beforeStretch: .25, afterStretch: .25 })
    const columns = [
      { cells: [slow(), slow('bass')] },
      { cells: [slow()] },
      { cells: [slow()] },
    ]
    expect(solveScoreSpacing(columns, 100, true).positions).toEqual([5, 50, 95])
  })
  it('shares surplus with bar edges while preserving rigid interiors', () => {
    const columns = [
      { cells: [cell()], fixedAfter: 10 },
      { cells: [cell('melody', { afterStretch: .5 })] },
      { cells: [cell('melody', { beforeStretch: .5 })] },
      { cells: [cell()] },
    ]
    const solve = (width: number) => solveScoreSpacing(columns, width, true, {left:true,right:true}).positions
    const a = solve(200), b = solve(300)
    const leftGrowth = b[0]! - a[0]!
    const growth = (i: number) => b[i+1]! - b[i]! - a[i+1]! + a[i]!
    expect(b[1]! - b[0]!).toBe(10)
    expect(growth(1) / leftGrowth).toBeCloseTo(.5, 10)
    expect(growth(2) / leftGrowth).toBeCloseTo(1, 10)
    expect((100 - (b.at(-1)! - a.at(-1)!)) / leftGrowth).toBeCloseTo(1, 10)
    expect(solveScoreSpacing([{cells:[cell()]}], 100, true, {left:true,right:true}).positions).toEqual([50])
  })
  it('keeps minimum clearances even when a supplied width cannot fit them', () => {
    const columns = Array.from({length:4},()=>({cells:[cell()]}))
    const result = solveScoreSpacing(columns,52)
    expect(result).toEqual({positions:[11,33,55,77],minimumWidth:88,stretchWeight:3})
    const filled = solveScoreSpacing(columns,52,true)
    expect(filled.positions).toEqual([5,27,49,71])
    expect(filled.positions.at(-1)! + 5).toBeGreaterThan(52)
  })
  it('reserves the widest simultaneous voice and aligns all voices to one column', () => {
    const result=solveScoreSpacing([{cells:[cell(),cell('bass',{left:20,right:15})]},{cells:[cell(),cell('bass')]}])
    expect(result.positions).toEqual([26,58])
    expect(result.minimumWidth).toBe(69)
  })
  it('does not copy another voice’s lyric expansion into an absent voice’s elastic placeholder', () => {
    const result = solveScoreSpacing([
      {cells:[cell('melody',{right:30}),cell('bass',{right:1})]},
      {cells:[cell('bass',{left:20,right:20,placeholderLeft:5,placeholderRight:5})]},
      {cells:[cell('melody'),cell('bass')]},
    ])
    expect(result.positions).toEqual([11,52,89])
    expect(result.minimumWidth).toBe(100)
  })
  it('preserves asymmetric attachment clearance and validates width', () => {
    const result=solveScoreSpacing([{cells:[cell('melody',{left:25})]},{cells:[cell()]}],100,true)
    expect(result.positions).toEqual([25,95])
    expect(()=>solveScoreSpacing([{cells:[cell()]}],0)).toThrow()
    expect(solveScoreSpacing([],100)).toEqual({positions:[],minimumWidth:0,stretchWeight:0})
  })
  it.each([52, 100, 300])('keeps rigid internal distances under minimum spacing and justification at %s', width => {
    const result = solveScoreSpacing([{cells:[cell()], fixedAfter:20}, {cells:[cell()], fixedAfter:15}, {cells:[cell()]}, {cells:[cell()]}], width, true)
    expect(result.positions[1]! - result.positions[0]!).toBeCloseTo(20, 8)
    expect(result.positions[2]! - result.positions[1]!).toBeCloseTo(15, 8)
    expect(result.positions[0]).toBeCloseTo(5, 8)
    expect(result.positions.at(-1)).toBeCloseTo(Math.max(width - 5, 62), 8)
  })
  it('reserves interior ink of every simultaneous lane in a rigid group', () => {
    const columns = [{cells:[cell(),cell('bass')],fixedAfter:20}, {cells:[cell(),cell('bass',{left:40,right:50})],fixedAfter:15}, {cells:[cell(),cell('bass')]}]
    const result = solveScoreSpacing(columns)
    expect(result.positions[1]! - 40).toBeGreaterThanOrEqual(0)
    expect(result.positions[1]! + 50).toBeLessThanOrEqual(result.minimumWidth)
    const followed = solveScoreSpacing([...columns,{cells:[cell(),cell('bass')]}])
    expect(followed.positions[3]! - 5).toBeGreaterThanOrEqual(followed.positions[1]! + 50)
  })

})

it('minimum-only numbered spacing distributes positive surplus without natural compression', () => {
  const columns = [1, 2, 3].map(() => ({ cells: [cell('melody', {
    beforeNatural: 50, afterNatural: 50, preferredAdvance: 100,
  })] }))
  const minimum = solveScoreMinimumSpacing(columns)
  const filled = solveScoreMinimumSpacing(columns, 100, true)
  const below = solveScoreMinimumSpacing(columns, 10, true)
  expect(filled).not.toHaveProperty('compressionPenalty')
  expect(filled.positions[1]! - filled.positions[0]!).toBeGreaterThan(minimum.positions[1]! - minimum.positions[0]!)
  expect(below.positions[1]! - below.positions[0]!).toBeGreaterThanOrEqual(minimum.positions[1]! - minimum.positions[0]!)
  expect(filled.positions.at(-1)! + 5).toBeCloseTo(100)
})

it.each([0, 1, 2])('applies a %spx pair gap across sparse lyric slots without exterior padding', gap => {
  const lyric = (lane: string) => cell(lane, { sparse: true, left: 20, right: 20, before: 9, after: 9, beforeStretch: 0, afterStretch: 0 })
  const music = () => cell('music', { left: 1, right: 1, before: 0, after: 0 })
  const columns = [{ cells: [music(), lyric('lyric-1')] }, { cells: [music(), lyric('lyric-2')] },
    { cells: [music()] }, { cells: [music(), lyric('lyric-1'), lyric('lyric-2')] }]
  applyScorePairGap(columns, gap, lane => lane.startsWith('lyric-'))
  expect(columns[0]!.cells[1]!.before).toBe(0)
  expect(columns[1]!.cells[1]!.before).toBe(0)
  expect(columns[3]!.cells.slice(1).map(c => [c.before, c.after])).toEqual([[gap, 0], [gap, 0]])
  const fresh = structuredClone(columns)
  cacheScoreMinimumSpacing(columns)
  for (const width of [1, 200]) {
    const solved = solveScoreMinimumSpacing(columns, width, true)
    expect(solved).toEqual(solveScoreMinimumSpacing(fresh, width, true))
    expect(solved.positions[0]).toBe(20)
    expect(solved.positions[3]! - solved.positions[1]! - 40).toBeGreaterThanOrEqual(gap - 1e-9)
    expect(solved.positions[3]! + 20).toBeCloseTo(solved.minimumWidth > width ? solved.minimumWidth : width)
  }
})
