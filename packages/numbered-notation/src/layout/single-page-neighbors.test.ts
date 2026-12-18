import { expect, it } from 'vitest'
import { withScoreWidthCandidatePolicy } from './width-candidate-policy.js'
import { planScoreRowCandidates, prepareScoreRowSearch } from './row-planning.js'
import { singlePageNeighbors, singlePageProof } from './single-page-neighbors.js'
import type { ScorePageBlock } from './geometry.js'

it('keeps two-step neighbors even if the intermediate layout exceeds one page', () => {
  const graph = Array.from({ length: 6 }, (_, start) =>
    Array.from({ length: 6 - start }, (_, i) => ({ end: start + i + 1, density: .8 })))
  const plans = [[1, 6]]
  const neighbors = singlePageNeighbors(graph, plans, {
    gap: 4, available: 24, row: (_, end) => {
      const height = end === 2 ? 25 : 10
      return { height, core: { top: 0, bottom: height }, ink: [{ left: 0, right: 1, top: 0, bottom: height }] }
    },
  })
  expect(neighbors).toEqual([[3, 6]])
  expect(plans).toEqual([[1, 6]])
})

it('offers moves in the graph’s supplied endpoint order', () => {
  const graph = Array.from({ length: 8 }, (_, start) => Array.from({ length: 8 - start },
    (_, i) => ({ end: start + i + 1, density: .8 })))
  const page = { gap: 4, available: 40, row: () => ({ height: 10, core: { top: 0, bottom: 10 } }) }
  expect(singlePageNeighbors(graph, [[4, 8]], page)).toEqual([[2, 8], [3, 8], [5, 8], [6, 8]])
  expect(singlePageNeighbors(graph.map(group => group.toReversed()), [[4, 8]], page))
    .toEqual([[6, 8], [5, 8], [3, 8], [2, 8]])
})

it('matches exhaustive legal moves across sparse graphs, mandatory cuts and overflow edges', () => {
  let seed = 157
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  for (let sample = 0; sample < 80; sample++) {
    const graph = Array.from({ length: 10 }, (_, start) =>
      Array.from({ length: Math.min(5, 10 - start) }, (_, i) => ({ end: start + i + 1, density: random() * 1.15 }))
        .filter(edge => (edge.end === start + 1 || random() > .25) && (sample % 2 || start >= 6 || edge.end <= 6)))
    const seeds = planScoreRowCandidates(graph, .5)
    const seen = new Set(seeds.map(plan => plan.join()))
    let layer = seeds
    const expected: string[] = []
    for (let depth = 0; depth < 2; depth++) {
      const next: number[][] = []
      for (const plan of layer) for (let i = 0; i < plan.length - 1; i++) for (const delta of [-1, 1]) {
        const moved = plan.slice()
        moved[i] = moved[i]! + delta
        if (seen.has(moved.join()) || ![i, i + 1].every(j => graph[moved[j - 1] ?? 0]?.some(edge =>
          edge.end === moved[j] && edge.density <= 1))) continue
        seen.add(moved.join())
        expected.push(moved.join())
        next.push(moved)
      }
      layer = next
    }
    const actual = singlePageNeighbors(graph, seeds, { gap: 2, available: 200, row: () => ({
      height: 10, core: { top: -5, bottom: 5 }, ink: [{ left: 0, right: 10, top: -5, bottom: 5 }],
    }) })
    expect(actual.map(plan => plan.join()).sort()).toEqual(expected.sort())
  }
})

it('matches exhaustive page-feasible neighbors when an unchanged prefix already exceeds the page', () => {
  let seed = 911
  const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647 }
  for (let sample = 0; sample < 60; sample++) {
    const graph = Array.from({ length: 12 }, (_, start) =>
      Array.from({ length: Math.min(5, 12 - start) }, (_, i) => ({ end: start + i + 1, density: .6 }))
        .filter(edge => edge.end === start + 1 || random() > .2))
    const plans = planScoreRowCandidates(graph, .5)
    const row = (start: number, end: number) => {
      const height = 8 + ((start * 7 + end * 11 + sample * 3) % 9)
      return { height, core: { top: 0, bottom: height }, ink: [{ left: 0, right: 10, top: 0, bottom: height }] }
    }
    const page = { gap: 3, available: 70 + sample % 35, minimumCore: 1, row }
    const proof = singlePageProof(graph.length, page)
    const reference = singlePageProof(graph.length, page)
    // Exercise empty, partial and complete knowledge before the family bound.
    for (let start = 0; start < graph.length; start++) for (const edge of graph[start]!)
      if ((start + edge.end) % 4 < sample % 4) proof.at(start, edge.end)
    const seen = new Set(plans.map(plan => plan.join(',')))
    let layer = plans
    const expected = new Set<string>()
    for (let depth = 0; depth < 2; depth++) {
      const next: number[][] = []
      for (const plan of layer) for (let i = 0; i < plan.length - 1; i++) for (const delta of [-1, 1]) {
        const moved = plan.slice()
        moved[i] = moved[i]! + delta
        const key = moved.join(',')
        if (seen.has(key) || !moved.every((end, j) => graph[moved[j - 1] ?? 0]?.some(edge => edge.end === end && edge.density <= 1))) continue
        seen.add(key)
        next.push(moved)
        if (reference.fits(moved)) expected.add(key)
      }
      layer = next
    }
    const actual = singlePageNeighbors(graph, plans, page, proof).map(plan => plan.join(','))
    expect(actual.sort()).toEqual([...expected].sort())
  }
})

it('uses measured ending ink only with the same preceding breaks in that section', () => {
  const row = (bottom: number) => ({ height: bottom, core: { top: 0, bottom },
    ink: [{ left: 0, right: 10, top: 0, bottom }] })
  const proof = singlePageProof(8, {
    gap: 2, available: 58, row: () => row(10), sectionEnd: end => end === 3 || end === 8,
  })
  const ends = [1, 3, 4, 6, 8]
  expect(proof.fits(ends)).toBe(true)
  proof.resolve(ends, 4, { ...row(11), resolvedInk: true })
  expect(proof.fits(ends)).toBe(false)
  expect(proof.fits([2, 3, 4, 6, 8])).toBe(false)
  expect(proof.fits([1, 3, 5, 6, 8])).toBe(true)
})

it('uses fixed-width ending bounds only for certified full-frame prefixes', () => {
  const search = prepareScoreRowSearch(8, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    (start, end) => {
      const gap = end === 8 ? 16 : start === 3 || end === 3 ? 3 : 20
      return { gap, gaps: [gap], density: .8 }
    })
  const row = (height: number): ScorePageBlock => ({ height, core: { top: 0, bottom: height },
    ink: [{ left: 0, right: 10, top: 0, bottom: height }] })
  let calls = 0
  const proof = singlePageProof(8, { gap: 2, available: 40, row: () => row(10),
    sectionEnd: end => end === 8, fullEnding: search.fullEnding,
    fullEndingRow() { calls++; return row(20) } })
  expect(proof.fits([1, 5, 8])).toBe(false)
  expect(proof.fits([2, 5, 8])).toBe(false)
  expect(calls).toBe(1)
  expect(proof.fits([3, 5, 8])).toBe(true)
  expect(calls).toBe(1)
  for (let i = 0; i < 2; i++) proof.resolve([1, 5, 8], i, { ...row(10), resolvedInk: true })
  expect(proof.resolvedBlocks([1, 5, 8])).toBeUndefined()
  proof.resolve([1, 5, 8], 2, { ...row(25), resolvedInk: true })
  expect(proof.resolvedBlocks([1, 5, 8])?.at(-1)?.height).toBe(25)
  expect(proof.fits([1, 5, 8])).toBe(false)
  expect(calls).toBe(1)
})

it('falls back when optional full-frame ending geometry is unavailable', () => {
  const proof = singlePageProof(3, { gap: 2, available: 34, sectionEnd: end => end === 3,
    fullEnding: () => true, fullEndingRow: () => { throw new Error('Unavailable geometry') },
    row: () => ({ height: 10, core: { top: 0, bottom: 10 } }) })
  expect(proof.fits([1, 2, 3])).toBe(true)
  expect(proof.fits([1, 3])).toBe(true)
})

it('updates cached adjacent distances when a row acquires positioned ink', () => {
  const row = () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 10, top: 0, bottom: 10 }] })
  const proof = singlePageProof(3, { gap: 4, available: 38, row })
  const ends = [1, 2, 3]
  expect(proof.fits(ends)).toBe(true)
  proof.resolve(ends, 0, { ...row(), resolvedInk: true })
  expect(proof.fits(ends)).toBe(true)
  proof.resolve(ends, 1, { ...row(), resolvedInk: true, ink: [{ left: 0, right: 10, top: -9, bottom: 10 }] })
  expect(proof.fits(ends)).toBe(false)
})

it('matches fresh proofs across repeated prefixes, shorter paths and resolved row updates', () => {
  const plans = Array.from({ length: 128 }, (_, mask) =>
    [...Array.from({ length: 7 }, (_, i) => i + 1).filter((_, i) => mask & (1 << i)), 8])
  const row = (start: number, end: number): ScorePageBlock => {
    const height = 8 + (start * 3 + end * 7) % 9
    return { height, core: { top: 0, bottom: height },
      ink: [{ left: 0, right: 20, top: -2, bottom: height }] }
  }
  const updates = [
    { ends: [1, 3, 5, 8], index: 0 },
    { ends: [1, 3, 5, 8], index: 1 },
    { ends: [1, 3, 5, 8], index: 3 },
    { ends: [2, 3, 5, 8], index: 0 },
  ]
  for (const available of [50, 90, 160]) {
    const page = { gap: 4, available, row, sectionEnd: (end: number) => end === 3 || end === 8,
      lyricSpacing: { minimum: 4, comfortable: 12, maximum: 20 } }
    const proof = singlePageProof(8, page)
    const apply = (target: typeof proof, update: typeof updates[number]) => {
      const { ends, index } = update
      const block = row(ends[index - 1] ?? 0, ends[index]!)
      target.resolve(ends, index, { ...block, resolvedInk: true, lyricLayers: index % 2,
        ink: [{ left: 0, right: 20, top: -7, bottom: block.height + 4 }] })
    }
    for (let stage = 0; stage <= updates.length; stage++) {
      if (stage) apply(proof, updates[stage - 1]!)
      for (const ends of [...plans, ...plans.toReversed()]) {
        const fresh = singlePageProof(8, page)
        for (const update of updates.slice(0, stage)) apply(fresh, update)
        for (const maximum of [.1, 1, Infinity])
          expect(proof.fits(ends, 0, maximum)).toBe(fresh.fits(ends, 0, maximum))
      }
    }
  }
})

it('keeps minimum-gap distances separate across row identities and larger gaps', () => {
  const proof = singlePageProof(4, { available: 100, gap: 4,
    row: start => ({ height: 10, core: { top: -2 * start, bottom: 10 } }) })
  const upper = proof.at(0, 1), lower = proof.at(1, 3), alternative = proof.at(2, 3)
  expect(proof.distance(upper, lower)).toBe(16)
  expect(proof.distance(upper, lower, 8)).toBe(20)
  expect(proof.distance(upper, lower)).toBe(16)
  expect(proof.distance(upper, alternative)).toBe(18)
  expect(proof.distance(upper, lower)).toBe(16)
  proof.resolve([1, 3], 1, { height: 18, core: { top: -8, bottom: 10 }, resolvedInk: true })
  const resolved = proof.at(1, 3)
  expect(proof.distance(upper, resolved)).toBe(22)
  expect(proof.distance(upper, resolved, 8)).toBe(26)
  expect(proof.distance(upper, resolved)).toBe(22)
})

it('resolves an ending by exact width only after its ordinary rows are reusable', () => {
  const row = () => ({ height: 10, core: { top: 0, bottom: 10 }, resolvedInk: true,
    ink: [{ left: 0, right: 10, top: 0, bottom: 10 }] })
  let calls = 0
  const proof = singlePageProof(8, { available: 100, gap: 2, row, sectionEnd: end => end === 8,
    endingWidth(ends) { calls++; return ends[0] === 2 ? 60 : 61 } })
  const original = [1, 5, 8], equivalent = [2, 5, 8], different = [3, 5, 8]
  const tail = row()
  proof.resolve(original, 2, tail, 60)
  expect(proof.resolvedBlocks(equivalent)).toBeUndefined()
  expect(calls).toBe(0)
  for (const ends of [equivalent, different]) for (let i = 0; i < 2; i++) proof.resolve(ends, i, row())
  expect(proof.resolvedBlocks(equivalent)?.at(-1)).toBe(tail)
  expect(calls).toBe(1)
  expect(proof.resolvedBlocks(different)).toBeUndefined()
  expect(calls).toBe(2)
})

it('invalidates a repeated height rejection when an ending is reused by exact width', () => {
  const row = (height: number): ScorePageBlock => ({ height, core: { top: 0, bottom: height },
    ink: [{ left: 0, right: 10, top: 0, bottom: height }] })
  const proof = singlePageProof(8, { available: 40, gap: 2,
    row: (_, end) => row(end === 8 ? 30 : 10), sectionEnd: end => end === 8, endingWidth: () => 60 })
  const original = [1, 5, 8], equivalent = [2, 5, 8]
  proof.resolve(original, 2, { ...row(10), resolvedInk: true }, 60)
  for (let i = 0; i < 2; i++) proof.resolve(equivalent, i, { ...row(10), resolvedInk: true })
  expect(proof.fits(equivalent)).toBe(false)
  expect(proof.fits(equivalent)).toBe(false)
  expect(proof.resolvedBlocks(equivalent)).toHaveLength(3)
  expect(proof.fits(equivalent)).toBe(true)
})

it('uses the shared hard row floor for instrumental and lyric rows', () => {
  const page = { available: 35, gap: 12, row: () => ({
    height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 1, top: 0, bottom: 10 }],
  }) }
  const instrumental = singlePageProof(2, { ...page, instrumentalSpacing: { minimum: 12, comfortable: 24, maximum: 36 } })
  expect(instrumental.fits([1, 2], 1, 1)).toBe(true)
  expect(instrumental.fits([1, 2], 1, 2)).toBe(true)
  expect(singlePageProof(2, page).fits([1, 2], 1, 1)).toBe(true)
})

it('keeps exactly the affordable exhaustive neighbors on a tall graph', () => {
  const graph = Array.from({ length: 32 }, (_, start) =>
    Array.from({ length: Math.min(4, 32 - start) }, (_, i) => ({ end: start + i + 1, density: .2 * (i + 1) })))
  const plans = planScoreRowCandidates(graph, .5)
  const page = { gap: 2, available: 14 * 12 - 2 - 5e-7, row: () => ({
    height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 10, top: 0, bottom: 10 }],
  }) }
  const search = prepareScoreRowSearch(graph.length, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    (start, end) => ({ gap: 35 / (end - start), gaps: [35 / (end - start)], density: .2 * (end - start) }))
  const budget = withScoreWidthCandidatePolicy({ widthBound: { width: 540, quality: .8 } }, () => search.neighborBudget(540))!
  const all = singlePageNeighbors(graph, plans, { ...page, available: 1000 })
  const expected = all.filter(plan => plan.length <= 14 && budget.accepts(plan))
  expect(expected.some(plan => plan.length === 14)).toBe(true)
  expect(expected.length).toBeLessThan(all.length)
  expect(singlePageNeighbors(graph, plans, { ...page, budget })).toEqual(expected)
})

it('leaves visual clearance pricing to resolved pagination', () => {
  const row = () => ({ height: 10, core: { top: 0, bottom: 10 },
    ink: [{ left: 0, right: 1, top: 0, bottom: 10 }] })
  const proof = singlePageProof(3, { available: 66.1, gap: 12, row,
    lyricSpacing: { minimum: 12, comfortable: 24, maximum: 36 } })
  const ends = [1, 2, 3]
  proof.resolve(ends, 0, { ...row(), resolvedInk: true, lyricLayers: 1 })
  expect(proof.fits(ends, 1, 1)).toBe(true)
  proof.resolve(ends, 1, { ...row(), resolvedInk: true, lyricLayers: 0 })
  expect(proof.fits(ends, 1, 1)).toBe(true)
  expect(proof.fits(ends, 1, Infinity)).toBe(true)
})

it('rejects an unaffordable neighborhood before preparing seed geometry', () => {
  const graph = Array.from({ length: 8 }, (_, start) =>
    Array.from({ length: 8 - start }, (_, i) => ({ end: start + i + 1, density: .8 })))
  const search = prepareScoreRowSearch(8, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    () => ({ gaps: [1], density: .8 }))
  const budget = withScoreWidthCandidatePolicy({ widthBound: { width: 540, quality: .8 } },
    () => search.neighborBudget(540))!
  let calls = 0
  const result = singlePageNeighbors(graph, [[2, 4, 6, 8]], {
    available: 1000, gap: 2, budget,
    row() { calls++; return { height: 10, core: { top: 0, bottom: 10 } } },
  })
  expect(result).toEqual([])
  expect(calls).toBe(0)
})

it('preserves every affordable neighbor when prefix width variation rejects branches', () => {
  const graph = Array.from({ length: 16 }, (_, start) =>
    Array.from({ length: Math.min(5, 16 - start) }, (_, i) => ({ end: start + i + 1, density: .15 * (i + 1) })))
  const plans = planScoreRowCandidates(graph, .5)
  const page = { gap: 2, available: 160, row: (start: number, end: number) => {
    const height = 8 + (start * 7 + end * 11) % 9
    return { height, core: { top: 0, bottom: height }, ink: [{ left: 0, right: 10, top: 0, bottom: height }] }
  } }
  const all = singlePageNeighbors(graph, plans, page)
  for (let sample = 0; sample < 30; sample++) {
    const search = prepareScoreRowSearch(graph.length, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
      (start, end) => ({ gap: 30 / (end - start), gaps: [30 / (end - start)], density: .15 * (end - start),
        available: 100, comfortWidth: 20 + (start * 17 + end * 31 + sample * 13) % 180 }))
    const maximum = .15 + sample / 30
    const budget = withScoreWidthCandidatePolicy({ widthBound: { width: 540, quality: 1 / (1 + maximum) } },
      () => search.neighborBudget(540))!
    const expected = all.filter(plan => budget.accepts(plan))
    expect(singlePageNeighbors(graph, plans, { ...page, budget })).toEqual(expected)
  }
})

it('keeps every affordable row count including exact page-edge fits', () => {
  const graph = Array.from({ length: 12 }, (_, start) =>
    Array.from({ length: Math.min(4, 12 - start) }, (_, i) => ({ end: start + i + 1, density: .2 * (i + 1) })))
  const search = prepareScoreRowSearch(graph.length, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    () => ({ gaps: [16], density: .8 }))
  const limit = withScoreWidthCandidatePolicy({ widthBound: { width: 540, quality: .8 } }, () =>
    search.maximumRows(540, 46 - 5e-7, 2, 10))
  expect(limit).toBe(4)
  const all = planScoreRowCandidates(graph, .5, true, undefined, search.intervalCost)
  const limited = planScoreRowCandidates(graph, .5, true, undefined, search.intervalCost, undefined, limit)
  expect(limited).toEqual(all.filter(plan => plan.length <= limit))
})

it('shares an ending across prefixes only when both must fill its frame', () => {
  const search = prepareScoreRowSearch(8, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    (start, end) => {
      const gap = end === 8 ? 16 : start === 3 || end === 3 ? 3 : 20
      return { gap, gaps: [gap], density: .8 }
    })
  const row = (bottom: number) => ({ height: bottom, core: { top: 0, bottom },
    ink: [{ left: 0, right: 10, top: 0, bottom }] })
  const proof = singlePageProof(8, {
    gap: 2, available: 34, row: () => row(10), sectionEnd: end => end === 8, fullEnding: search.fullEnding,
  })
  proof.resolve([1, 5, 8], 2, { ...row(11), resolvedInk: true })
  expect(proof.fits([2, 5, 8])).toBe(false)
  expect(proof.fits([3, 5, 8])).toBe(true)
  expect(proof.fits([2, 6, 8])).toBe(true)
})

it('estimates occupancy on the shortest seed using adjacent ink and available music height', () => {
  const proof = singlePageProof(4, { available: 50, gap: 4, row: () => ({
    height: 12, core: { top: -5, bottom: 5 }, resolvedInk: true,
    ink: [{ left: 0, right: 10, top: -7, bottom: 5 }],
  }) })
  expect(proof.pilotOccupancy([[1, 2, 3, 4], [2, 4]])).toBe(24 / 50)
})

it('keeps exact instrumental gap ties and never charges the same gap to lyric rows', () => {
  const graph = Array.from({ length: 4 }, (_, start) =>
    Array.from({ length: 4 - start }, (_, i) => ({ end: start + i + 1, density: .8 })))
  const search = prepareScoreRowSearch(4, { minimum: 12, maximum: 24, reference: 18, tight: 6 },
    () => ({ gap: 16, gaps: [16], density: .8 }))
  const budget = withScoreWidthCandidatePolicy({ widthBound: { width: 640, quality: .8 } }, () => search.neighborBudget(540))
  const spacing = { minimum: 12, comfortable: 24, maximum: 36 }
  const page = { gap: 12, available: 38, budget, row: () => ({
    height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 1, top: 0, bottom: 10 }],
  }) }
  const seeds = [[1, 4]]
  expect(singlePageNeighbors(graph, seeds, { ...page, instrumentalSpacing: spacing })).toEqual([[2, 4], [3, 4]])
  expect(singlePageNeighbors(graph, seeds, { ...page, available: 37, instrumentalSpacing: spacing })).toEqual([[2, 4], [3, 4]])
  expect(singlePageNeighbors(graph, seeds, { ...page, available: 37, lyricSpacing: spacing })).toEqual([[2, 4], [3, 4]])
})
