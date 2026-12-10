import { scorePhysicalSpacing, scoreSpacingRows } from '@m3n/numbered-notation/layout'

/** Change sample weighting only: identical full-width trials, curves and row variance.
 * Actual shortened endings must never feed width/tier ranking through this audit. */
export function compareSpacingAggregation(lines, comfort) {
  const rows = lines.map(line => ({ gaps: line.fullWidthRhythmicGaps, gap: line.fullWidthRhythmicGap, width: 1, available: 1 }))
  if (rows.some(row => !Array.isArray(row.gaps))) throw new Error('Full-width spacing metadata is required')
  const interval = scorePhysicalSpacing(rows.flatMap(row => row.gaps), comfort.reference, comfort.tight,
    rows.flatMap(row => row.gap === undefined ? [] : [row.gap]), comfort)
  const row = scoreSpacingRows(rows, comfort)
  return { interval, row }
}
