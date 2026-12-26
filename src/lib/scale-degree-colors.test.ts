import { describe, expect, it } from 'vitest'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from './scale-degree-colors'

describe('staff and numbered scale-degree colors', () => {
  it('keeps a distinct functional color assigned to every movable-do degree', () => {
    expect(SCALE_DEGREE_COLORS).toEqual({
      1: '#111827', 2: '#388E3C', 3: '#806000', 4: '#0F766E',
      5: '#DC2626', 6: '#2563EB', 7: '#581C87',
    })
    expect(new Set(Object.values(SCALE_DEGREE_COLORS)).size).toBe(7)
  })

  it('maintains at least 4:1 contrast against the white score paper', () => {
    for (const color of Object.values(SCALE_DEGREE_COLORS)) expect(whiteContrastRatio(color), color).toBeGreaterThanOrEqual(4)
  })
})
