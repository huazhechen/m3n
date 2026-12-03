import type { ScoreStorage } from './local.js'

export function createScoreFavorites(storage: ScoreStorage) {
  const FAVORITES_KEY = 'm3n:score-favorites'

  function readScoreFavorites(): Set<string> {
    try {
      const value: unknown = JSON.parse(storage.getItem(FAVORITES_KEY) ?? '[]')
      return new Set(Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [])
    } catch { return new Set() }
  }

  function writeScoreFavorites(favorites: ReadonlySet<string>): boolean {
    try {
      storage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]))
      return true
    } catch { return false }
  }

  return { readScoreFavorites, writeScoreFavorites }
}
