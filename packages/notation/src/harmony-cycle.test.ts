import { expect, it } from 'vitest'
import { cycleEvidence } from './harmony-cycle.js'

function evidence(pattern: number[], times: number, variation = -1) {
  const frames = Array.from({ length: times }, () => pattern).flat()
  const beats = frames.flatMap((root, i) => i === variation ? [1, 6] : [root, (root + (root === 2 ? 3 : 4)) % 12])
    .map(note => Array.from({ length: 12 }, (_, pc) => Number(pc === note)))
  return cycleEvidence(beats, 2)
}

it('finds a short cycle after eight bars and strengthens it across repeats', () => {
  const period = [0, 5, 2, 7]
  const four = evidence(period, 4)
  expect(four.map(h => h?.root)).toEqual(Array(4).fill(period).flat())
  expect(four.every(h => h?.period === 2)).toBe(true)
  expect(evidence(period, 8)[0]!.weight).toBeGreaterThan(four[0]!.weight)
})

it('allows a local exception without moving the next chord out of phase', () => {
  const hints = evidence([0, 5, 2, 7], 8, 12)
  expect(hints[12]?.weight).toBe(0)
  expect(hints[13]?.root).toBe(5)
  expect(hints[16]?.root).toBe(0)
})

it('does not invent repeats from a single measure or force motion over a pedal', () => {
  expect(evidence([0, 5], 1).every(h => !h)).toBe(true)
  expect(evidence([0, 0], 16).filter(Boolean)).toHaveLength(0)
  expect(evidence([0, 5], 16).filter(Boolean)).toHaveLength(0)
})

it('requires complete turns covering at least eight bars', () => {
  for (const pattern of [[0, 5, 2, 7], [0, 5, 2, 7, 5, 0], [0, 5, 2, 7, 5, 0, 7, 2]]) {
    const turns = Math.ceil(16 / pattern.length)
    expect(evidence(pattern, turns - 1).filter(Boolean)).toHaveLength(0)
    expect(evidence(pattern, turns).map(h => h?.period)).toEqual(Array(turns * pattern.length).fill(pattern.length / 2))
  }
})

it('uses an entire rotated progression to resolve a shared third and fifth', () => {
  const row = (pitch: number) => Array.from({ length: 12 }, (_, i) => Number(pitch === i))
  // The last phase has A and C only. The surrounding G–Em–Am points to F.
  const slices = Array(3).fill([7, 11, 4, 11, 9, 0, 9, 0]).flat().map(row)
  expect(cycleEvidence(slices).map(h => h?.root)).toEqual(Array(3).fill([7, 4, 9, 5]).flat())
  expect(cycleEvidence(slices, 1, false)[3]?.root).toBe(9)
})

it('offers complete rotated plans only after eight bars of harmonic motion', () => {
  const plans: import('./harmony-cycle.js').CyclePlan[] = []
  const collect = (notes: number[]) => cycleEvidence(notes.map(note =>
    Array.from({ length: 12 }, (_, pc) => Number(pc === note))), 1, true, plans)
  const turns = Array(2).fill([7, 11, 4, 11, 9, 0, 5, 9]).flat()
  collect(turns.slice(2))
  collect(Array(8).fill([7, 11]).flat())
  expect(plans).toHaveLength(0)
  collect(turns)
  expect(plans).toContainEqual(expect.objectContaining({ start: 0, end: 8, roots: [7, 4, 9, 5] }))
})

it('validates a new period against unseen turns and rejects a contradictory repeat', () => {
  const collect = (notes: number[]) => {
    const plans: import('./harmony-cycle.js').CyclePlan[] = []
    cycleEvidence(notes.map(note => Array.from({ length: 12 }, (_, pc) => Number(pc === note))), 1, false, plans)
    return plans.map(plan => plan.roots)
  }
  const turn = [9, 4, 5, 0, 7, 2]
  expect(collect([...turn, ...turn, ...turn])).toContainEqual([9, 5, 7])
  expect(collect([...turn, ...turn])).toEqual([])
  expect(collect([...turn, ...turn, 1, 6, 1, 6, 1, 6])).not.toContainEqual([9, 5, 7])
  expect(collect(Array(10).fill([9, 0]).flat())).toEqual([])
})
