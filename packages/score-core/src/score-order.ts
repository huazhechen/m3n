// Some native mini-program runtimes do not expose Intl. Do not let sorting
// prevent their shared library module (and therefore the home page) loading.
const titleCollator = typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
  ? new Intl.Collator('en', { numeric: true, sensitivity: 'base' }) : undefined

function compareTitleKeys(a: string, b: string): number {
  if (titleCollator) return titleCollator.compare(a, b)
  const left = a.toLowerCase().match(/\d+|\D+/g) ?? []
  const right = b.toLowerCase().match(/\d+|\D+/g) ?? []
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    let x = left[index]!
    let y = right[index]!
    if (/^\d/.test(x) && /^\d/.test(y)) {
      x = x.replace(/^0+/, '') || '0'
      y = y.replace(/^0+/, '') || '0'
      if (x.length !== y.length) return x.length - y.length
    }
    if (x !== y) return x < y ? -1 : 1
  }
  return left.length - right.length
}

type TitleOrder = { title: string; titleSortKey: string }

/** Compare the catalog's precomputed pronunciation keys. */
export function sortScoresByTitle<T extends TitleOrder>(scores: readonly T[]): T[] {
  return [...scores].sort((a, b) => compareTitleKeys(a.titleSortKey, b.titleSortKey)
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
