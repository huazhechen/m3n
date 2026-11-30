/** Serializable source interval index. Queries preserve the original input order. */
export type SourceRangeIndex<T> = { entries: Array<{ start: number; end: number; ordinal: number; value: T }>; maximumEnds: number[] }

export function indexSourceRanges<T>(values: readonly T[], range: (value: T) => { start: number; end: number }): SourceRangeIndex<T> {
  const entries = values.map((value, ordinal) => ({ ...range(value), value, ordinal })).sort((a, b) => a.start - b.start || a.ordinal - b.ordinal)
  const maximumEnds: number[] = []
  const build = (node: number, start: number, end: number): number => {
    if (end - start === 1) return maximumEnds[node] = entries[start]!.end
    const middle = (start + end) >>> 1
    return maximumEnds[node] = Math.max(build(node * 2, start, middle), build(node * 2 + 1, middle, end))
  }
  if (entries.length) build(1, 0, entries.length)
  return { entries, maximumEnds }
}

/** Intervals covering a point (exclusive end), or an entire event (inclusive end). */
export function sourceRangesCovering<T>(index: SourceRangeIndex<T>, start: number, end?: number): T[] {
  const result: SourceRangeIndex<T>['entries'] = []
  const visit = (node: number, low: number, high: number) => {
    if (index.entries[low]!.start > start || (end === undefined ? index.maximumEnds[node]! <= start : index.maximumEnds[node]! < end)) return
    if (high - low === 1) { result.push(index.entries[low]!); return }
    const middle = (low + high) >>> 1
    visit(node * 2, low, middle)
    visit(node * 2 + 1, middle, high)
  }
  if (index.entries.length) visit(1, 0, index.entries.length)
  return result.sort((a, b) => a.ordinal - b.ordinal).map(item => item.value)
}

/** Events contained in a phrase. Binary search skips every preceding phrase. */
export function sourceRangesWithin<T>(index: SourceRangeIndex<T>, start: number, end: number): T[] {
  let low = 0, high = index.entries.length
  while (low < high) { const middle = (low + high) >>> 1; if (index.entries[middle]!.start < start) low = middle + 1; else high = middle }
  const result: SourceRangeIndex<T>['entries'] = []
  for (let at = low; at < index.entries.length && index.entries[at]!.start <= end; at++) {
    const entry = index.entries[at]!
    if (entry.end <= end) result.push(entry)
  }
  return result.sort((a, b) => a.ordinal - b.ordinal).map(item => item.value)
}
