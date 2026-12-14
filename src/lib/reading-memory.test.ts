import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readMemory, recentScores, recordVisit, writeMemory } from './reading-memory'

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
})
afterEach(() => { vi.unstubAllGlobals() })

it('moves revisits to the front, caps each library at three and isolates settings', () => {
  for (const id of ['a', 'b', 'c', 'b', 'd', 'works:b']) recordVisit(id)
  expect(recentScores(false)).toEqual(['d', 'b', 'c'])
  expect(recentScores(true)).toEqual(['works:b'])
  writeMemory('b', { measure: 'bar-3', bpm: 84, transpose: 2 })
  expect(readMemory('b')).toEqual({ measure: 'bar-3', bpm: 84, transpose: 2 })
  expect(readMemory('works:b')).toEqual({ bpm: null, transpose: 0 })
})

it('keeps reading available without local storage', () => {
  vi.stubGlobal('localStorage', undefined)
  recordVisit('a')
  writeMemory('a', { bpm: 60, transpose: 1 })
  expect(recentScores(false)).toEqual([])
  expect(readMemory('a')).toEqual({ bpm: null, transpose: 0 })
})
