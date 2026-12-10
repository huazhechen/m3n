export { scoreIndex, libraryIndexLayout, libraryIndexPosition } from './library-index.js'
export type { LibraryIndexEntry, LibraryIndexGroup, LibraryIndexTargets } from './library-index.js'
import { scoreTitleInitial } from './score-order.js'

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
  const favoriteCards = scores.filter(card => favorites.has(card.key))
  if (favoriteCards.length) grouped.set('★', { initial: '★', title: '收藏', order: -2, items: favoriteCards })
  for (const card of scores) {
    const initial = card.isLocal ? '☆' : categorized ? card.category?.id ?? 'other' : scoreTitleInitial(card.titleSortKey)
    const title = card.isLocal ? '本地作品' : categorized ? card.category?.title ?? '其他曲目' : initial
    const order = card.isLocal ? -1 : card.category?.order ?? Number.MAX_SAFE_INTEGER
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
