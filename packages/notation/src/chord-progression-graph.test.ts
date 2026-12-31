import { describe, expect, it } from 'vitest'
import { harmonyNode, harmonyTransitionWeight } from './chord-progression-graph.js'

describe('functional harmony graph', () => {
  it('models common progressions as weighted directed edges, including Canon links', () => {
    const canon = ['I', 'V', 'vi', 'iii', 'IV', 'I', 'IV', 'V'] as const
    const score = canon.slice(1).reduce((sum, node, index) => (
      sum + harmonyTransitionWeight(canon[index], node, '')
    ), 0)
    expect(score).toBeGreaterThan(2)
    expect(harmonyTransitionWeight('V', 'I', '')).toBeGreaterThan(harmonyTransitionWeight('I', 'V', ''))
    expect(harmonyTransitionWeight('V7', 'i', 'm')).toBeGreaterThan(harmonyTransitionWeight('i', 'V7', 'm'))
  })

  it('distinguishes triads, diminished chords and dominant sevenths by function', () => {
    expect(harmonyNode(5, [0, 4, 7], '')).toBe('V')
    expect(harmonyNode(5, [0, 4, 7, 10], '')).toBe('V7')
    expect(harmonyNode(7, [0, 3, 6], '')).toBe('vii°')
    expect(harmonyNode(5, [0, 3, 7, 10], 'm')).toBe('v')
    expect(harmonyNode(5, [0, 4, 7, 10], 'm')).toBe('V7')
    expect(harmonyNode(6, [0, 4, 7], 'm')).toBe('VI')
  })
})
