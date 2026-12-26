import { describe, expect, it } from 'vitest'
import { SCALE_DEGREE_COLORS, whiteContrastRatio } from './scale-degree-colors'

describe('staff and numbered scale-degree colors', () => {
  it('keeps a distinct functional color assigned to every movable-do degree', () => {
    expect(SCALE_DEGREE_COLORS).toEqual({
      1: '#111827', 2: '#0A7D0A', 3: '#6E6E09', 4: '#0A7676',
      5: '#D51111', 6: '#5353F1', 7: '#BC0FBC',
    })
    expect(new Set(Object.values(SCALE_DEGREE_COLORS)).size).toBe(7)
  })

  it('maintains at least 4:1 contrast against the white score paper', () => {
    for (const color of Object.values(SCALE_DEGREE_COLORS)) expect(whiteContrastRatio(color), color).toBeGreaterThanOrEqual(4)
  })
})
