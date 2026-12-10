/** Small-score oracle only; exhaustive bar-boundary partitions grow as 2^(n-1).
 * Production geometry determines feasibility; no approximate width filter. */
export function readingPartitions(count) {
  if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error('Partition audit supports 1 to 10 measures')
  return Array.from({ length: 2 ** (count - 1) }, (_, mask) =>
    Array.from({ length: count }, (_, index) => index + 1).filter(end => end === count || mask & (1 << (end - 1))))
}

export function partitionRowLengths(ends) {
  return ends.map((end, index) => end - (ends[index - 1] ?? 0))
}

export function hasExactMeasurePartition(rows, ends) {
  const expected = partitionRowLengths(ends), measures = rows.flat()
  return expected.length === rows.length && expected.every((length, index) => length === rows[index].length)
    && measures.length === ends.at(-1) && new Set(measures).size === measures.length
}

/** Only explicit row boundaries change; pitches, text, duration and identity stay fixed. */
export function forceReadingPartition(score, ends) {
  const forced = structuredClone(score), measures = forced.parts.get('score').melody
  const count = measures.filter(measure => measure.events.length).length
  if (ends.at(-1) !== count || measures.slice(0, count).some(measure => !measure.events.length))
    throw new Error('Partition does not cover the synthetic score')
  for (const [index, measure] of measures.entries()) {
    delete measure.breakBefore
    measure.breakAfter = ends.includes(index + 1) && index + 1 < count
  }
  return forced
}
