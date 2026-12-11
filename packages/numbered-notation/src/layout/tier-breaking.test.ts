import { expect, it } from 'vitest'
import { planScoreTier, planScoreTierCandidates } from './tier-breaking.js'
import { minimumScoreWidthForRows } from './width-search.mjs'
import { prepareScorePagination } from './pagination.js'
import { scoreVerticalSpacing } from './policy.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import type { ScorePageBlock } from './geometry.js'

it('retains sparse rows in every tier without exemptions', () => {
  const graph = [[{end: 1, density: .6}], [{end: 2, density: .1}]]
  expect(planScoreTier(graph, 2/3)).toEqual([1, 2])
  expect(planScoreTier(graph, .5)).toEqual([1, 2])
})

it('finds the smallest whole-pixel width for an exact row count without overflow', () => {
  const candidates = (width: number) => [[{ end: 1, density: 320 / width }, { end: 2, density: 378 / width }],
    [{ end: 2, density: 220 / width }, { end: 3, density: 345 / width }], [{ end: 3, density: 330 / width }]]
  expect(minimumScoreWidthForRows({ minimum: 320, maximum: 540, step: 1 }, 2, .67, candidates))
    .toEqual({ width: 345, ends: [1, 3] })
  expect(minimumScoreWidthForRows({ minimum: 320, maximum: 344, step: 1 }, 2, .67, candidates)).toBeUndefined()
})
it('prefers balanced pairs over a dense row followed by one sparse terminal bar', () => {
  const graph = [[{end:2,density:.565},{end:3,density:.846}],[],[{end:4,density:.549}],[{end:4,density:.242}]]
  expect(planScoreTier(graph, 2/3)).toEqual([2,4])
})
it('matches exhaustive legal break plans with every row scored', () => {
  let seed = 67
  const random = () => {seed = seed * 16807 % 2147483647; return seed / 2147483647}
  for (let trial = 0; trial < 60; trial++) {
    const graph: ScoreLineCandidate[][] = Array.from({length: 7}, (_, start) =>
      Array.from({length: Math.min(3, 7 - start)}, (_, i) => ({end: start + i + 1, density: .3 + random() * .8})))
    let best = Infinity
    const visit = (start: number, cost: number) => {
      if (start === graph.length) {best = Math.min(best, cost); return}
      for (const row of graph[start]!)
        visit(row.end, cost + (Math.max(0, 1-row.density)**2 + Math.max(0, 1-row.density/(2/3))**2) + 100*Math.max(0,row.density-1)**2)
    }
    visit(0, 0)
    const ends = planScoreTier(graph, 2/3)
    if (!Number.isFinite(best)) {expect(ends).toBeUndefined(); continue}
    let start = 0, cost = 0
    for (const end of ends!) {const row = graph[start]!.find(row => row.end === end)!;
      cost += (Math.max(0, 1-row.density)**2 + Math.max(0, 1-row.density/(2/3))**2) + 100*Math.max(0,row.density-1)**2; start = end}
    expect(cost).toBeCloseTo(best, 10)
  }
})
it('adds only adjacent feasible row counts and matches exhaustive tier costs at each count', () => {
  let seed = 421
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  for (let trial = 0; trial < 60; trial++) {
    const graph: ScoreLineCandidate[][] = Array.from({ length: 7 }, (_, start) =>
      Array.from({ length: Math.min(3, 7 - start) }, (_, i) => ({ end: start + i + 1, density: .25 + random() * .85 })))
    // Missing crossing edges encode a mandatory boundary, including sparse rows.
    if (trial % 2) for (let start = 0; start < 3; start++) graph[start] = graph[start]!.filter(row => row.end <= 3)
    const objective = (density: number) => Math.max(0, 1 - density) ** 2 + Math.max(0, 1 - density / (2 / 3)) ** 2 + 100 * Math.max(0, density - 1) ** 2
    const byCount = new Map<number, number>()
    const visit = (start: number, count: number, cost: number) => {
      if (start === graph.length) { byCount.set(count, Math.min(byCount.get(count) ?? Infinity, cost)); return }
      for (const row of graph[start]!) visit(row.end, count + 1, cost + objective(row.density))
    }
    visit(0, 0, 0)
    const original = planScoreTier(graph, 2 / 3)!, plans = planScoreTierCandidates(graph, 2 / 3)
    expect(plans[0]).toEqual(original)
    expect(planScoreTierCandidates(graph, 2 / 3, false)).toEqual([original])
    expect(plans.map(plan => plan.length)).toEqual([original.length, ...[original.length - 1, original.length + 1].filter(count => byCount.has(count))])
    for (const plan of plans) {
      let start = 0, cost = 0
      for (const end of plan) { cost += objective(graph[start]!.find(row => row.end === end)!.density); start = end }
      expect(cost).toBeCloseTo(byCount.get(plan.length)!, 10)
      if (trial % 2) expect(plan).toContain(3)
    }
  }
  expect(planScoreTierCandidates([[]], .5)).toEqual([])
  expect(planScoreTierCandidates([], .5)).toEqual([[]])
  expect(planScoreTierCandidates([[{ end: 1, density: .4 }]], .5)).toEqual([[1]])
})
it.each(['numbered', 'staff'] as const)('maximizes one score-wide gap and repaginates in %s', notation => {
  const vertical = scoreVerticalSpacing(notation), em = vertical.minimum / .8
  const rows: ScorePageBlock[] = Array.from({length: 18}, () => ({height: em, core: {top:0,bottom:em}, ink: [{left:0,right:10,top:0,bottom:em}]}))
  const paginate = prepareScorePagination(rows)
  const options = {pageHeight: 18.7*em, margin:0, gap:vertical.minimum, vertical}
  const minimum = paginate({...options, vertical: {...vertical, maximum: vertical.minimum}})
  expect(minimum.positions.filter(p => p.page === 0)).toHaveLength(10)
  const fitted = paginate(options), n = fitted.coreGaps[0]!
  expect(fitted.heights).toHaveLength(2)
  expect(fitted.positions.filter(p => p.page === 0)).toHaveLength(9)
  expect(fitted.coreGaps).toEqual([n,n])
  expect(n).toBeCloseTo(1.2125*em, 5)
  expect(paginate({...options, vertical: {minimum:n+.001,comfortable:vertical.comfortable,maximum:n+.001}}).heights).toHaveLength(3)
})
it('checks remote ink without mutating measured row geometry', () => {
  const rows: ScorePageBlock[] = [0,20,0].map(left => ({height:10,core:{top:0,bottom:10},ink:[{left,right:left+10,top:0,bottom:10}]}))
  rows[0] = {...rows[0]!, ink:[{left:0,right:10,top:0,bottom:80}]}
  const before = JSON.stringify(rows)
  const fitted = prepareScorePagination(rows)({pageHeight:160,margin:0,gap:8,vertical:{minimum:8,comfortable:12,maximum:16}})
  expect(fitted.positions[2]!.top-fitted.positions[0]!.top).toBeGreaterThanOrEqual(80+.5*fitted.coreGaps[0]!)
  expect(JSON.stringify(rows)).toBe(before)
})
