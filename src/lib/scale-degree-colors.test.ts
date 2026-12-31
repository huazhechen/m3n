import { describe, expect, it } from 'vitest'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from './scale-degree-colors'

describe('staff and numbered scale-degree colors', () => {
  it('keeps a distinct functional color assigned to every movable-do degree', () => {
    expect(SCALE_DEGREE_COLORS).toEqual({
      1: '#000000', 2: '#409D24', 3: '#DE6800', 4: '#2055E5',
      5: '#E02020', 6: '#00A4B5', 7: '#EA00BD',
    })
    expect(new Set(Object.values(SCALE_DEGREE_COLORS)).size).toBe(7)
  })

  it('checks white-paper contrast for each approved degree', () => {
    const minimum = [4, 3.46, 3.45, 4, 4, 3, 4]
    Object.values(SCALE_DEGREE_COLORS).forEach((color, i) => {
      expect(whiteContrastRatio(color), color).toBeGreaterThanOrEqual(minimum[i]!)
    })
  })
})
