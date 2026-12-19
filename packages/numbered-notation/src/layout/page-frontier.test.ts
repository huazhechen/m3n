import { expect, it } from 'vitest'
import { pageFrontierPlans } from './page-frontier.js'
import { scoreHorizontalComfort } from './policy.js'
import { singlePageProof } from './single-page-neighbors.js'
import { prepareScoreRowSearch } from './row-planning.js'

it('matches exhaustive height/crowding frontiers across mandatory breaks, overflow and budgets', () => {
  const size = 10, gap = 4
  const graph = Array.from({ length: size }, (_, start) =>
    Array.from({ length: Math.min(4, size - start) }, (_, i) =>
      ({ end: start + i + 1, density: i === 3 && start % 2 ? 1.1 : .8 }))
      .filter(({ end }) => start >= 5 || end <= 5))
  const height = (start: number, end: number) => 10 + (start * end + end) % 7
  const search = prepareScoreRowSearch(size, scoreHorizontalComfort(), (start, end) =>
    ({ gaps: [12], visualDensityCost: (end - start) ** 2, density: .8 }))
  for (const available of [45, 75, 120]) for (const limit of [3, 6, 16, Infinity]) {
    const proof = singlePageProof(size, { available, gap, row(start, end) {
      const bottom = height(start, end)
      return { height: bottom, core: { top: 0, bottom }, ink: [{ top: 0, bottom, left: 0, right: 1 }] }
    } })
    const budget = search.neighborBudget(540, limit) ?? { rowAt: search.rowAt, maximum: limit }
    function metrics(plan: number[]) {
      let start = 0, y = -gap, squares = 0
      for (const end of plan) {
        y += height(start, end) + gap
        squares += (end - start) ** 4
        start = end
      }
      return { count: plan.length, last: plan.at(-2), y, squares }
    }
    const legal: ReturnType<typeof metrics>[] = []
    function visit(start: number, plan: number[]) {
      if (start === size) {
        const row = metrics(plan)
        if (row.y <= available && row.squares <= limit ** 2 * row.count) legal.push(row)
      } else for (const edge of graph[start]!) if (edge.density <= 1) visit(edge.end, [...plan, edge.end])
    }
    visit(0, [])
    const expected = legal.filter(a => !legal.some(b => a.count === b.count && a.last === b.last &&
      b.y <= a.y && b.squares <= a.squares && (b.y < a.y || b.squares < a.squares)))
    const actual = pageFrontierPlans(graph, proof, budget, 10, gap)
    const coarse = singlePageProof(size, { available, gap, row: () => ({
      height: 1, core: { top: 0, bottom: 1 },
    }) })
    expect(pageFrontierPlans(graph, proof, budget, 10, gap, coarse)).toEqual(actual)
    expect(actual.every(plan => plan.includes(5))).toBe(true)
    expect(actual.map(plan => JSON.stringify(metrics(plan))).sort())
      .toEqual([...new Set(expected.map(row => JSON.stringify(row)))].sort())
  }
})
