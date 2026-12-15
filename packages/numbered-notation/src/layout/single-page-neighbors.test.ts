import { expect, it } from 'vitest'
import { planScoreTierCandidates } from './tier-breaking.js'
import { singlePageNeighbors, singlePageProof } from './single-page-neighbors.js'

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

it('matches exhaustive legal moves across sparse graphs, mandatory cuts and overflow edges', () => {
  let seed = 157
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }
  for (let sample = 0; sample < 80; sample++) {
    const graph = Array.from({ length: 10 }, (_, start) =>
      Array.from({ length: Math.min(5, 10 - start) }, (_, i) => ({ end: start + i + 1, density: random() * 1.15 }))
        .filter(edge => (edge.end === start + 1 || random() > .25) && (sample % 2 || start >= 6 || edge.end <= 6)))
    const seeds = planScoreTierCandidates(graph, .5)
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

it('reserves affordable core spacing only for instrumental rows', () => {
  const page = { available: 35, gap: 12, row: () => ({
    height: 10, core: { top: 0, bottom: 10 }, ink: [{ left: 0, right: 1, top: 0, bottom: 10 }],
  }) }
  const instrumental = singlePageProof(2, { ...page, instrumentalSpacing: { minimum: 12, comfortable: 24, maximum: 36 } })
  expect(instrumental.fits([1, 2], 1, 1)).toBe(false)
  expect(instrumental.fits([1, 2], 1, 2)).toBe(true)
  expect(singlePageProof(2, page).fits([1, 2], 1, 1)).toBe(true)
})
