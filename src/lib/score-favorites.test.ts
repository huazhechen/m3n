// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readScoreFavorites, writeScoreFavorites } from './score-favorites'

beforeEach(() => { const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    clear: () => values.clear(),
  }); localStorage.clear() })
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
it('tolerates malformed or unavailable storage and retains only string identities', () => {
  localStorage.setItem('m3n:score-favorites', 'broken')
  expect([...readScoreFavorites()]).toEqual([])
  localStorage.setItem('m3n:score-favorites', '["preset:a",null,3,"local:b","preset:a"]')
  expect([...readScoreFavorites()]).toEqual(['preset:a', 'local:b'])
  vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied') })
  expect([...readScoreFavorites()]).toEqual([])
})
it('roundtrips favorites for local and preset cards', () => {
  const favorites = new Set(['local:b', 'preset:c'])
  expect(writeScoreFavorites(favorites)).toBe(true)
  expect(readScoreFavorites()).toEqual(favorites)
})
