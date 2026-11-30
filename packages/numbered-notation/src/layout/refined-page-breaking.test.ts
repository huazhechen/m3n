import { expect, it } from 'vitest'
import { planScoreLinesGlobally, type ScoreLineCandidate } from './line-breaking.js'
import { greedyScoreLines, scoreLinePlanCost, planScoreLinesWithinPages } from './page-line-breaking.js'
import { planScoreLinesWithRefinedPages } from './refined-page-breaking.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'

it('matches complete page-constrained search through exact refinement', () => {
  let seed = 1097, violations = 0
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
  for (let trial = 0; trial < 120; trial++) {
    const count = 6 + trial % 2
    const graph: ScoreLineCandidate[][] = Array.from({ length: count }, (_, start) =>
      Array.from({ length: Math.min(3, count - start) }, (_, index) => ({ end: start + index + 1, density: .25 + random() * .75 })))
    const exact = graph.map((rows, start) => new Map(rows.map(row => {
      const bottom = 10 + random() * 60
      return [row.end, { height: bottom, core: { top: 0, bottom: 10 },
        ink: [{ left: start % 2 * 2, right: start % 2 * 2 + 1, top: 0, bottom }], resolvedInk: true } satisfies ScorePageBlock]
    })))
    const lower: ScorePageBlock = { height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 1, top: 0, bottom: 10 }], resolvedInk: false }
    const options = { pageHeight: 115, margin: 0, gap: 15, headerGap: 0,}
    const learned = new Map<string, ScorePageBlock>()
    const evaluate = (ends: number[]) => {
      let start = 0
      const blocks = ends.map(end => {
        const block = exact[start]!.get(end)!
        learned.set(`${start}:${end}`, block); start = end; return block
      })
      return { ends, pages: prepareScorePagination(blocks, {})(options).heights.length, value: ends }
    }
    const greedy = evaluate(greedyScoreLines(graph)), optimum = evaluate(planScoreLinesGlobally(graph))
    if (optimum.pages > greedy.pages) violations++
    const expected = planScoreLinesWithinPages(graph, greedy, optimum, evaluate)
    learned.clear()
    evaluate(greedy.ends); evaluate(optimum.ends)
    const timings:Record<string,number>={}
    const actual = planScoreLinesWithRefinedPages(graph, greedy, optimum, evaluate, {
      options, headers: [], revision: () => learned.size,
      blockFor: (start, end) => learned.get(`${start}:${end}`) ?? lower,
    },timings)
    expect(actual.ends, `trial ${trial}`).toEqual(expected.ends)
    expect(scoreLinePlanCost(graph, actual.ends)).toBeCloseTo(scoreLinePlanCost(graph, expected.ends), 12)
    expect(actual.pages).toBe(expected.pages)
  }
  expect(violations).toBeGreaterThan(10)
})

it('propagates geometry failures', () => {
    const graph:ScoreLineCandidate[][]=[[{end:1,density:.9},{end:2,density:.1}],[{end:4,density:.9}],
      [{end:4,density:.1}],[{end:4,density:.9}]]
    const error=new Error('geometry interrupted')
    expect(()=>planScoreLinesWithRefinedPages(graph,{ends:[2,4],pages:1,value:[2,4]},
      {ends:[1,4],pages:2,value:[1,4]},()=>{throw error},{headers:[],revision:()=>0,
        options:{pageHeight:100,margin:0,gap:10,headerGap:0},blockFor:()=>{throw error}})).toThrow(error)
})
