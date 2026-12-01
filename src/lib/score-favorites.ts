const FAVORITES_KEY = 'm3n:score-favorites'

export function readScoreFavorites(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [])
  } catch { return new Set() }
}

export function writeScoreFavorites(favorites: ReadonlySet<string>): boolean {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]))
    return true
  } catch { return false }
}

/** Keep favorites in one leading group, without duplicating them under their initials. */
export function favoriteFirst<T extends { key: string }>(scores: readonly T[], favorites: ReadonlySet<string>): T[] {
  return [...scores].sort((a, b) => Number(favorites.has(b.key)) - Number(favorites.has(a.key)))
}
