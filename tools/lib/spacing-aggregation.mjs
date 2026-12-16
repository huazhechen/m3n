import { scorePhysicalSpacing, scoreFullWidthSpacing } from '@m3n/numbered-notation/layout'

/** Change sample weighting only: identical full-width trials, curves and row variance.
 * Actual shortened endings must never feed width/tier ranking through this audit. */
export function compareSpacingAggregation(lines, comfort) {
  const rows = lines.map(line => ({ gaps: line.fullWidthRhythmicGaps, gap: line.fullWidthRhythmicGap, visualDensityCost: line.fullWidthVisualDensityCost, width: 1, available: 1 }))
  if (rows.some(row => !Array.isArray(row.gaps))) throw new Error('Full-width spacing metadata is required')
  const interval = scorePhysicalSpacing(rows.flatMap(row => row.gaps), comfort.reference, comfort.tight,
    rows.flatMap(row => row.gap === undefined ? [] : [row.gap]), comfort)
  // Keep the same RMS visual component in both physical aggregation trials.
  const visualSquares = rows.reduce((sum, row) => sum + (row.visualDensityCost ?? 0) ** 2, 0)
  interval.spacingCrampedCost = Math.hypot(interval.spacingCrampedCost, Math.sqrt(visualSquares / Math.max(1, rows.length)))
  const row = scoreFullWidthSpacing(lines, comfort)
  interval.spacingUnevenCost = row.spacingUnevenCost
  interval.spacingCost = interval.spacingCrampedCost + interval.spacingExpandedCost + interval.spacingUnevenCost
  return { interval, row }
}
