import { describe, expect, it } from 'vitest'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from './scale-degree-colors'

describe('staff and numbered scale-degree colors', () => {
  it('keeps a distinct functional color assigned to every movable-do degree', () => {
    expect(SCALE_DEGREE_COLORS).toEqual({
      1: '#111827', 2: '#15803D', 3: '#A16207', 4: '#007C91',
      5: '#991B1B', 6: '#1E3A8A', 7: '#7C3AED',
    })
    expect(new Set(Object.values(SCALE_DEGREE_COLORS)).size).toBe(7)
  })

  it('maintains at least 4.5:1 contrast against the white score paper', () => {
    for (const color of Object.values(SCALE_DEGREE_COLORS)) expect(whiteContrastRatio(color), color).toBeGreaterThanOrEqual(4.5)
  })
})
