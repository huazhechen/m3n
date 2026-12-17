import { expect, it } from 'vitest'
import { planScoreRows, planScoreRowCandidates, prepareScoreRowSearch } from './row-planning.js'
import { scoreFullWidthSpacing, scoreNumberedCost } from './quality.js'
import { minimumScoreWidthForRows } from './width-search.mjs'
import { prepareScorePagination } from './pagination.js'
import { scoreHorizontalComfort, scoreVerticalSpacing } from './policy.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import type { ScorePageBlock } from './geometry.js'

it('reuses a full ending only when the shorter trial must incur alignment loss', () => {
  const comfort = scoreHorizontalComfort()
  const preceding = { width: 100, available: 100, gap: 18, gaps: [18], density: .5 }
  const full = { ...preceding, gap: 26, gaps: [26] }
  const ends = [1, 2]
  const atMidpoint = prepareScoreRowSearch(2, comfort, start => start ? { ...full, endingProbe: () => 20 } : preceding)
  expect(atMidpoint.fullEnding(ends, 0, 1)).toBe(true)

  const closeToFull = prepareScoreRowSearch(2, comfort, start => start ? { ...full, endingProbe: () => 17 } : preceding)
  expect(closeToFull.fullEnding(ends, 0, 1)).toBe(false)
})

it('retains sparse rows in every spacing graph without exemptions', () => {
  const graph = [[{end: 1, density: .6}], [{end: 2, density: .1}]]
  expect(planScoreRows(graph, 2/3)).toEqual([1, 2])
  expect(planScoreRows(graph, .5)).toEqual([1, 2])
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
  expect(planScoreRows(graph, 2/3)).toEqual([2,4])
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
    const ends = planScoreRows(graph, 2/3)
    if (!Number.isFinite(best)) {expect(ends).toBeUndefined(); continue}
    let start = 0, cost = 0
    for (const end of ends!) {const row = graph[start]!.find(row => row.end === end)!;
      cost += (Math.max(0, 1-row.density)**2 + Math.max(0, 1-row.density/(2/3))**2) + 100*Math.max(0,row.density-1)**2; start = end}
    expect(cost).toBeCloseTo(best, 10)
  }
})
it('covers all feasible row counts and matches exhaustive path costs at each count', () => {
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
    const original = planScoreRows(graph, 2 / 3)!, plans = planScoreRowCandidates(graph, 2 / 3)
    expect(plans[0]).toEqual(original)
    const limit = 1 + trial % graph.length
    expect(planScoreRowCandidates(graph, 2 / 3, true, original, undefined, undefined, limit))
      .toEqual(plans.filter((plan, index) => index === 0 || plan.length <= limit))
    expect(planScoreRowCandidates(graph, 2 / 3, false)).toEqual([original])
    expect(plans.map(plan => plan.length).sort()).toEqual([...byCount.keys()].sort())
    for (const plan of plans) {
      let start = 0, cost = 0
      for (const end of plan) { cost += objective(graph[start]!.find(row => row.end === end)!.density); start = end }
      expect(cost).toBeCloseTo(byCount.get(plan.length)!, 10)
      if (trial % 2) expect(plan).toContain(3)
    }
  }
  expect(planScoreRowCandidates([[]], .5)).toEqual([])
  expect(planScoreRowCandidates([], .5)).toEqual([[]])
  expect(planScoreRowCandidates([[{ end: 1, density: .4 }]], .5)).toEqual([[1]])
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

it('keeps unreachable counts out while including distant forced suffixes', () => {
  const graph = Array.from({ length: 8 }, (_, i) => [{ end: i + 1, density: .5 }])
  graph[0]!.push({ end: 7, density: 1 })
  expect(planScoreRowCandidates(graph, .5)).toEqual([[7, 8], [1, 2, 3, 4, 5, 6, 7, 8]])
})

it('adds a physical optimum for the same count and caches exact full-width scores', () => {
  const graph = [[{ end: 1, density: .5 }, { end: 2, density: .95 }],
    [{ end: 3, density: .5 }], [{ end: 3, density: .95 }]]
  const comfort = { tight: 6, reference: 18, minimum: 12, maximum: 24 }
  let calls = 0
  const measure = (start: number, end: number) => {
    const gap = start === 2 || end === 2 ? 7 : start ? 16 : 20
    return { gap, gaps: [gap, gap + 1], density: start === 2 ? 1.1 : .8 }
  }
  const search = prepareScoreRowSearch(graph.length, comfort, (start, end) => {
    calls++
    return measure(start, end)
  })
  const plans = planScoreRowCandidates(graph, .5, true, undefined, search.intervalCost)
  expect(plans).toEqual([[2, 3], [1, 3]])
  for (const plan of plans) {
    const rows = plan.map((end, i) => measure(plan[i - 1] ?? 0, end))
    const spacing = scoreFullWidthSpacing(rows.map(row => ({ fullWidthRhythmicGaps: row.gaps,
      fullWidthRhythmicGap: row.gap })), comfort)
    expect(search.horizontal(plan)).toEqual({ spacingCost: spacing.spacingCost,
      overflowCost: scoreNumberedCost(600, rows.map(row => row.density)).overflowCost })
  }
  expect(calls).toBe(4)
})

it('tightens the shared neighbor budget when a better incumbent arrives', () => {
  let limit = 10
  const search = prepareScoreRowSearch(2, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    () => ({ gap: 18, gaps: [18], density: .5 }))
  const budget = search.neighborBudget(540, () => limit)!
  expect(budget.accepts([1, 2])).toBe(true)
  const initial = budget.maximum
  limit = -0.1
  expect(budget.maximum).toBeLessThan(initial)
  expect(budget.accepts([1, 2])).toBe(false)
})

it('retains original proposals before adding distinct alternatives for increasingly severe rows', () => {
  // Every path uses two rows. The density winner is supplied by the adapter.
  // Discomfort pairs (0, 8), (3, 6), (5, 5) minimize powers 1, 2 and 4.
  const pairs = [[0, 8], [3, 6], [5, 5], [6, 6]]
  const graph = [pairs.map((_, i) => ({ end: i + 1, density: .8 })),
    ...pairs.map(() => [{ end: 5, density: .8 }])]
  const cost = (start: number, edge: ScoreLineCandidate) =>
    start === 0 ? pairs[edge.end - 1]![0]! : pairs[start - 1]![1]!
  const original = [4, 5]
  let evaluations = 0
  expect(planScoreRowCandidates(graph, .5, true, original, (start, edge) => {
    evaluations++
    return cost(start, edge)
  }))
    .toEqual([original, [1, 5], [2, 5], [3, 5]])
  expect(evaluations).toBe(graph.flat().length)
  expect(planScoreRowCandidates(graph, .5, false, original, cost)).toEqual([original])
  expect(planScoreRowCandidates(graph, .5, true, original, () => 0)).toEqual([original])
})

it.each([1, 2, 4])('includes the minimum power-%i discomfort plan at every reachable count', power => {
  let seed = 93
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  for (let sample = 0; sample < 60; sample++) {
    const graph = Array.from({ length: 8 }, (_, start) =>
      Array.from({ length: 8 - start }, (_, i) => ({ end: start + i + 1, density: random(), cost: random() }))
        .filter(() => random() < .55))
    const best = new Map<number, number>()
    function visit(start: number, count: number, cost: number) {
      if (start === graph.length) best.set(count, Math.min(cost, best.get(count) ?? Infinity))
      else for (const edge of graph[start]!) visit(edge.end, count + 1, cost + edge.cost ** power)
    }
    visit(0, 0, 0)
    const cost = (start: number, end: number) => graph[start]!.find(edge => edge.end === end)!.cost
    const plans = planScoreRowCandidates(graph, 2 / 3, true, undefined, (start, edge) => cost(start, edge.end))
    expect(new Set(plans.map(ends => ends.join(','))).size).toBe(plans.length)
    expect(new Set(plans.map(ends => ends.length))).toEqual(new Set(best.keys()))
    for (const [count, expected] of best) {
      const costs = plans.filter(ends => ends.length === count).map(ends =>
        ends.reduce((sum, end, index) => sum + cost(ends[index - 1] ?? 0, end) ** power, 0))
      expect(Math.min(...costs)).toBeCloseTo(expected, 12)
    }
  }
})

it('charges unabsorbed width to expansion in both row search and full scoring', () => {
  const comfort = { tight: 6, reference: 18, minimum: 12, maximum: 24 }
  const graph = [[{ end: 1, density: .25 }, { end: 2, density: .75 }],
    [{ end: 3, density: .75 }], [{ end: 3, density: .75 }]]
  const search = prepareScoreRowSearch(3, comfort, (start, end) => start === 0 && end === 1
    ? { gaps: [], available: 96, density: .25 }
    : { gap: 16, gaps: [16], available: 96, density: .75 })
  expect(search.intervalCost(0, graph[0]![0]!)).toBe(1)
  expect(search.horizontal([1, 3]).spacingCost).toBe(.5)
  expect(search.horizontal([2, 3]).spacingCost).toBe(0)
  const spacing = scoreFullWidthSpacing([{ rhythmicGaps: [] }, { unitRhythmicGap: 16, rhythmicGaps: [16] }],
    comfort, () => 72)
  expect(spacing).toMatchObject({ meanRhythmicGap: 16, meanRowRhythmicGap: 16, spacingExpandedCost: .5,
    spacingCost: .5, spacingCrampedCost: 0, spacingUnevenCost: 0 })
  expect(scoreFullWidthSpacing([{ rhythmicGaps: [] }], comfort, () => 24).spacingCost).toBe(0)
})

it.each(['numbered', 'staff'] as const)('uses row RMS for the exact %s bound and ranking, keeping proposals additive', notation => {
  const comfort = scoreHorizontalComfort(notation)
  // Row costs are 1.5 and 0 for crowding, 0 and 1 for expansion.
  const rows = [[9, 12], [72]]
  const search = prepareScoreRowSearch(rows.length, comfort, start => ({ gaps: rows[start]!, density: .5 }))
  const full = scoreFullWidthSpacing(rows.map(rhythmicGaps => ({ rhythmicGaps })), comfort)
  expect(full.spacingCrampedCost).toBeCloseTo(1.5 / Math.SQRT2, 12)
  expect(full.spacingExpandedCost).toBe(.5)
  expect(search.intervalCost(0, { end: 1, density: .5 })).toBe(1.5)
  expect(search.horizontal([1, 2]).spacingCost).toBe(full.spacingCost)
  expect(search.horizontal([]).spacingCost).toBe(0)
  expect(scoreFullWidthSpacing([[9, 12], [9, 12]].map(rhythmicGaps => ({ rhythmicGaps })), comfort).spacingCrampedCost).toBe(1.5)
})

it('adds independent repeat junction proposals without displacing natural or mandatory breaks', () => {
  const graph = Array.from({ length: 9 }, (_, start) =>
    Array.from({ length: Math.min(3, (start < 6 ? 6 : 9) - start) },
      (_, i) => ({ end: start + i + 1, density: (i + 1) / 3 })))
  const measures = graph.map((_, i) => ({
    source: { left: [2, 4, 6].includes(i) ? 'rptstart' : undefined,
      right: [1, 3, 5].includes(i) ? 'rptend' : undefined },
    lastFragment: true,
  }))
  const cost = (_start: number, row: ScoreLineCandidate) => 1 - row.density
  const natural = planScoreRowCandidates(graph, .5, true, undefined, cost)
  const expanded = planScoreRowCandidates(graph, .5, true, undefined, cost, measures)
  expect(expanded.slice(0, natural.length)).toEqual(natural)
  expect(expanded.length).toBeGreaterThan(natural.length)
  expect(new Set(expanded.map(plan => plan.join(','))).size).toBe(expanded.length)
  expect(expanded.every(plan => plan.includes(6))).toBe(true)
  for (const cut of [2, 4]) {
    const forced = graph.map((rows, start) => rows.filter(row => start >= cut || row.end <= cut))
    for (const plan of planScoreRowCandidates(forced, .5, true, undefined, cost))
      expect(expanded).toContainEqual(plan)
  }
  expect(planScoreRowCandidates(graph, .5, false, undefined, cost, measures)).toEqual([natural[0]])
  // Neither an internal fragment nor a repeat already forced onto a new
  // line creates additional plans.
  const fragments = measures.map((m, i) => ({ ...m, lastFragment: i !== 1, continuation: i === 4 }))
  expect(planScoreRowCandidates(graph, .5, true, undefined, cost, fragments)).toEqual(natural)
})

it('finds balanced breaks when every legal rhythm gap is comfortable', () => {
  const graph = [[{ end: 1, density: .6 }, { end: 2, density: .7 }],
    [{ end: 3, density: .6 }], [{ end: 3, density: .7 }]]
  const search = prepareScoreRowSearch(3, scoreHorizontalComfort(), (start, end) => {
    const gap = start === 1 || end === 1 ? 18 : start === 0 ? 12 : 24
    return { gap, gaps: [gap], density: .7, available: 100, comfortWidth: 100 + (18 - gap) }
  })
  const plans = planScoreRowCandidates(graph, 2 / 3, true, undefined, search.intervalCost,
    undefined, 2, search.balanceCost)
  expect(plans).toEqual([[2, 3], [1, 3]])
  expect(search.horizontal([1, 3]).spacingCost).toBeLessThan(search.horizontal([2, 3]).spacingCost)
})

it('combines both sides of a shared break before a more difficult turn', () => {
  const graph = [[1, 2], [2], [3, 4], [4]].map(ends => ends.map(end => ({ end, density: .8 })))
  const measures = graph.map((_, i) => ({ source: {}, lastFragment: true, pageTurn: { before: i === 3 ? .25 : 0 } }))
  const plans = planScoreRowCandidates(graph, .7, true, undefined, undefined, measures)
  expect(plans).toEqual(expect.arrayContaining([[2, 4], [1, 2, 4], [2, 3, 4], [1, 2, 3, 4]]))
  expect(new Set(plans.map(plan => plan.join())).size).toBe(4)
  expect(planScoreRowCandidates(graph, .7, true, undefined, undefined, measures, 2)).toEqual([[2, 4]])
})

it('keeps splice order and deduplication across multi-digit break endpoints', () => {
  const graph = Array.from({ length: 14 }, (_, start) =>
    Array.from({ length: Math.min(4, 14 - start) }, (_, index) => ({
      end: start + index + 1, density: (index + 1) / 4,
    })))
  const measures = graph.map((_, index) => ({ source: {}, lastFragment: true,
    pageTurn: { before: index % 3 === 2 ? .25 : 0 } }))
  const cost = (start: number, row: ScoreLineCandidate) => (start * 3 + row.end * 7) % 11 / 11
  const seeds = planScoreRowCandidates(graph, .7, true, undefined, cost)
  const expected = [...seeds]
  const seen = new Set(seeds.map(plan => plan.join(',')))
  const groups = new Map<number, number[][]>()
  for (const plan of seeds) groups.set(plan.length, [...(groups.get(plan.length) ?? []), plan])
  for (const [count, shorter] of groups) for (const short of shorter)
    for (const long of groups.get(count + 2) ?? []) for (let index = 0; index < count - 1; index++) {
      const cut = short[index]!
      if (long[index + 1] !== cut || !cut || measures[cut]!.pageTurn.before >= (measures[cut + 1]?.pageTurn.before ?? 0)) continue
      for (const plan of [long.slice(0, index + 1).concat(short.slice(index)), short.slice(0, index).concat(long.slice(index + 1))]) {
        const key = plan.join(',')
        if (!seen.has(key)) { seen.add(key); expected.push(plan) }
      }
    }
  expect(expected.length).toBeGreaterThan(seeds.length)
  expect(planScoreRowCandidates(graph, .7, true, undefined, cost, measures)).toEqual(expected)
})

it('splices a secondary rhythmic prefix at a turn even when all direct paths split the suffix', () => {
  const edge = (end: number, penalty = 0) => ({ end, density: 1, penalty })
  const graph = [[edge(1, 4), edge(2, 3), edge(3)], [edge(3)], [edge(3)], [edge(4), edge(6, 1)], [edge(6)], []]
  const measures = graph.map((_, i) => ({ source: {}, lastFragment: true, pageTurn: { before: Number(i > 3) } }))
  const rhythm = (_: number, row: ScoreLineCandidate) => row.end === 1 ? 2 : row.end === 2 ? 4 : row.penalty ?? 0
  const direct = planScoreRowCandidates(graph, .5, true, undefined, rhythm)
  expect(direct).not.toContainEqual([1, 3, 6])
  const plans = planScoreRowCandidates(graph, .5, true, undefined, rhythm, measures)
  expect(plans).toContainEqual([1, 3, 6])
  expect(plans).toContainEqual([2, 3, 6])
})
