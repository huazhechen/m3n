/** Physical clearance between two visible music elements. Exterior margins have no interval. */
export type ScoreRhythmicInterval = { start: number; end: number; left: number; right: number; weight: number }
export function measureScoreRhythmicIntervals(positions: readonly number[], intervals: readonly ScoreRhythmicInterval[], collectGaps = true) {
  let clearance = 0, weight = 0
  const gaps: number[] = []
  for (const interval of intervals) {
    const value = Math.max(0, positions[interval.end]! - interval.left - positions[interval.start]! - interval.right)
    clearance += value; weight += interval.weight
    if (collectGaps) gaps.push(value / interval.weight)
  }
  return { gap: weight > 0 ? clearance / weight : undefined, clearance, weight, gaps }
}
