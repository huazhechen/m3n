/** Maximum end of any note overlapping each half-open event span. No quantization. */
export function overlappingNoteEnds(notes: readonly { start: number; end: number }[], spans: readonly { start: number; end: number }[]): Array<number | undefined> {
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  const maximumEnds: number[] = []
  let maximum = -Infinity
  for (const note of sorted) { maximum = Math.max(maximum, note.end); maximumEnds.push(maximum) }
  return spans.map(span => {
    let low = 0, high = sorted.length
    while (low < high) { const middle = (low + high) >>> 1; if (sorted[middle]!.start < span.end) low = middle + 1; else high = middle }
    const end = maximumEnds[low - 1]
    return end !== undefined && end > span.start ? end : undefined
  })
}
