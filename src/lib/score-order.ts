const titleCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

type TitleOrder = { title: string; titleSortKey: string }

/** Compare the catalog's precomputed pronunciation keys. */
export function sortScoresByTitle<T extends TitleOrder>(scores: readonly T[]): T[] {
  return [...scores].sort((a, b) => titleCollator.compare(a.titleSortKey, b.titleSortKey)
    || a.title.localeCompare(b.title, 'zh-Hans-CN'))
}

export function scoreTitleInitial(titleSortKey: string): string {
  const initial = titleSortKey.charAt(0).toUpperCase()
  return /^[A-Z]$/.test(initial) ? initial : '#'
}

/** Latest edits first; retain the existing order when timestamps match. */
export function sortScoresByModifiedTime<T extends { modifiedAt: number }>(scores: readonly T[]): T[] {
  return [...scores].sort((a, b) => b.modifiedAt - a.modifiedAt)
}

/** Follow the library's category order; uncategorized scores come last in title order. */
export function sortScoresByCategory<T extends TitleOrder & { category?: { order: number; itemOrder: number } }>(scores: readonly T[]): T[] {
  return sortScoresByTitle(scores).sort((a, b) =>
    (a.category?.order ?? Number.MAX_SAFE_INTEGER) - (b.category?.order ?? Number.MAX_SAFE_INTEGER)
    || (a.category?.itemOrder ?? Number.MAX_SAFE_INTEGER) - (b.category?.itemOrder ?? Number.MAX_SAFE_INTEGER))
}
