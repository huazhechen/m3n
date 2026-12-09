import { indexSourceRanges, sourceRangesCovering, type ScoreSourceRange } from '@m3n/notation'

/** One immutable analysis snapshot, preserving original overlap and whitespace priority. */
export function createScoreSourceIndex(ranges: readonly ScoreSourceRange[]) {
  const byId = new Map<string, ScoreSourceRange>()
  const intervals = indexSourceRanges(ranges, range => ({ start: range.sourceStart, end: range.sourceEnd }))
  const latest: ScoreSourceRange[] = []
  let ordinal = -1
  for (const [at, entry] of intervals.entries.entries()) {
    ordinal = Math.max(ordinal, entry.ordinal)
    latest[at] = ranges[ordinal]!
  }
  for (const range of ranges) if (!byId.has(range.xmlId)) byId.set(range.xmlId, range)
  return {
    byId,
    at(position: number) {
      const covering = sourceRangesCovering(intervals, position)[0]
      if (covering) return covering
      let low = 0, high = intervals.entries.length
      while (low < high) {
        const middle = (low + high) >>> 1
        if (intervals.entries[middle]!.start < position) low = middle + 1
        else high = middle
      }
      return latest[low - 1]
    },
  }
}
