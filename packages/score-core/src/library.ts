export { scoreIndex, libraryIndexLayout, libraryIndexPosition } from './library-index.js'
export type { LibraryIndexEntry, LibraryIndexGroup, LibraryIndexTargets } from './library-index.js'
import { scoreTitleInitial } from './score-order.js'
import { isLocalScoreId } from './local-scores.js'

/** Keep favorites in one leading group, without duplicating them under their initials. */
export function favoriteFirst<T extends { key: string }>(scores: readonly T[], favorites: ReadonlySet<string>): T[] {
  return [...scores].sort((a, b) => Number(favorites.has(b.key)) - Number(favorites.has(a.key)))
}

export { sortScoresByTitle, sortScoresByModifiedTime, sortScoresByCategory, scoreTitleInitial } from './score-order.js'
export { matchesScoreSearch } from './score-search.js'

type CatalogCard = {
  key: string
  titleSortKey: string
  isLocal: boolean
  category?: { id: string; title: string; order: number; itemOrder: number }
}

export function groupScoreCards<T extends CatalogCard>(scores: readonly T[], categorized: boolean, favorites: ReadonlySet<string>) {
  const grouped = new Map<string, { initial: string; title: string; order: number; items: T[] }>()
  for (const card of scores) {
    const isFavoriteGroup = favorites.has(card.key)
    const initial = isFavoriteGroup ? '★' : card.isLocal ? '☆' : categorized ? card.category?.id ?? 'other' : scoreTitleInitial(card.titleSortKey)
    const title = isFavoriteGroup ? '收藏' : card.isLocal ? '本地作品' : categorized ? card.category?.title ?? '其他曲目' : initial
    const order = isFavoriteGroup ? -2 : card.isLocal ? -1 : card.category?.order ?? Number.MAX_SAFE_INTEGER
    const group = grouped.get(initial) ?? { initial, title, order, items: [] }
    group.items.push(card)
    grouped.set(initial, group)
  }
  const result = [...grouped.values()]
  if (categorized) {
    for (const group of result) if (group.initial !== '☆' && group.initial !== '★') {
      group.items.sort((a, b) => (a.category?.itemOrder ?? Number.MAX_SAFE_INTEGER) - (b.category?.itemOrder ?? Number.MAX_SAFE_INTEGER))
    }
    result.sort((a, b) => a.order - b.order)
  }
  return result
}

/** Resolve built-in scores and local creations through the platform's repositories. */
export async function readScoreSource(id: string, library: {
  has(slug: string): boolean
  read(slug: string): Promise<string | null>
  local(id: string): { source: string } | null
}) {
  if (isLocalScoreId(id)) return library.local(id)?.source ?? null
  return library.has(id) ? library.read(id) : null
}
