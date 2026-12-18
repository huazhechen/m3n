import { expect, it } from 'vitest'
import { sortedScorePageInk } from './page-geometry.js'

it('reuses sorted immutable ink without changing its order', () => {
  const ink = [
    { left: 0, right: 2, top: 1, bottom: 3 },
    { left: 4, right: 6, top: 2, bottom: 4 },
  ]

  expect(sortedScorePageInk(ink, 0, true)).toBe(ink)
})

it('sorts unsorted immutable ink in a separate array', () => {
  const ink = [
    { left: 4, right: 6, top: 2, bottom: 4 },
    { left: 0, right: 2, top: 1, bottom: 3 },
  ]

  const sorted = sortedScorePageInk(ink, 0, true)

  expect(sorted).not.toBe(ink)
  expect(sorted.map(piece => piece.left)).toEqual([0, 4])
  expect(ink.map(piece => piece.left)).toEqual([4, 0])
})

it('copies frozen ink and normalizes nonzero axes', () => {
  const ink = Object.freeze([{ left: 0, right: 2, top: 8, bottom: 12 }])

  const sorted = sortedScorePageInk(ink, 4, true)

  expect(sorted).not.toBe(ink)
  expect(sorted[0]).toEqual({ left: 0, right: 2, top: 4, bottom: 8 })
})
