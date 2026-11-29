/** Synthetic fixtures are independent of the published score catalog. */
export const densityCases = [
  { file: 'rhythmic-density.m3n', limit: { staffHeight: 110, staffRows: 1, numberedHeight: 120, numberedRows: 1, heightRatio: 1.1, events: 29 } },
  { file: 'lyric-density.m3n', limit: { staffHeight: 200, staffRows: 2, numberedHeight: 200, numberedRows: 2, heightRatio: 1.15, events: 32 } },
  { file: 'forced-lines-density.m3n', limit: { staffHeight: 280, staffRows: 4, numberedHeight: 250, numberedRows: 4, heightRatio: 1.3, events: 64,
    lineEnds: ['m3n-measure-1-4', 'm3n-measure-1-8', 'm3n-measure-1-12'] } },
  { file: 'ending-density.m3n', limit: { staffHeight: 110, staffRows: 1, numberedHeight: 120, numberedRows: 1, heightRatio: 1.1, events: 16 } },
  { file: 'grand-staff-density.m3n', limit: { staffHeight: 220, staffRows: 1, numberedHeight: 240, numberedRows: 1, heightRatio: 1.15, events: 18 } },
]

/** Physical size, density and explicit musical boundaries are stable contracts.
 * Soft phrase boundaries may reflow when spacing/scoring changes.
 */
export function densityRegressionFailures(result, limit, width) {
  const failures = []
  for (const notation of ['staff', 'numbered']) {
    const layout = result[notation]
    for (const key of ['naturalHeight', 'rows', 'pages', 'displayedEvents']) {
      if (!Number.isFinite(layout[key]) || layout[key] <= 0) failures.push(`${notation} invalid ${key}`)
    }
    if (limit.events !== undefined && layout.displayedEvents !== limit.events) failures.push(`${notation} expected events`)
    if (layout.naturalHeight > limit[`${notation}Height`]) failures.push(`${notation} continuous height`)
    if (layout.rows > limit[`${notation}Rows`]) failures.push(`${notation} row count`)
    for (const id of limit.lineEnds ?? []) {
      if (!layout.measureRows.some(row => row.at(-1) === id)) failures.push(`${notation} explicit line end ${id}`)
    }
  }
  if (result.staff.naturalHeight / result.numbered.naturalHeight > limit.heightRatio) failures.push('height ratio')
  if (result.staff.displayedEvents !== result.numbered.displayedEvents) failures.push('displayed events')
  for (const [key, expected] of Object.entries({ staffFrameMm: 8.71875, numberedFrameMm: 8.71875, lyricEmMm: 4.06875 })) {
    if (!Number.isFinite(result.readability[key]) || Math.abs(result.readability[key] - expected * 640 / width) > .001) failures.push(key)
  }
  return failures
}
