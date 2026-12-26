import { describe, expect, it } from 'vitest'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from './scale-degree-colors'

describe('staff and numbered scale-degree colors', () => {
  it('keeps a distinct functional color assigned to every movable-do degree', () => {
    expect(SCALE_DEGREE_COLORS).toEqual({
      1: '#172554', 2: '#C2410C', 3: '#1D4ED8', 4: '#9F1239',
      5: '#0F766E', 6: '#A16207', 7: '#7E22CE',
    })
    expect(new Set(Object.values(SCALE_DEGREE_COLORS)).size).toBe(7)
  })

  it('maintains at least 4.5:1 contrast against the white score paper', () => {
    for (const color of Object.values(SCALE_DEGREE_COLORS)) expect(whiteContrastRatio(color), color).toBeGreaterThanOrEqual(4.5)
  })
})
