import { scoreEndingWhitespace, scoreSpacingRows, type ScoreSpacingRow, type ScoreSpacingComfort } from './quality.js'

/** Justify rows whose natural spacing fills at least three quarters of
 * the frame. Shorter examples keep their scale and hard clearances. */
export function fitNaturalScoreRow(minimum: number, full: ScoreSpacingRow,
  measure: (width: number) => ScoreSpacingRow, comfort: ScoreSpacingComfort): ScoreSpacingRow {
  const threshold = full.width * 0.75
  if (minimum >= threshold) return full
  const limit = 1.25 * comfort.reference
  if (full.gaps.length && full.gaps.every(gap => gap <= limit)) return full
  const first = measure(minimum)
  if (!full.gaps.length) return first
  const limits = first.gaps.map(gap => Math.max(limit, gap))
  const fits = (row: ScoreSpacingRow) => row.gaps.every((gap, index) => gap <= limits[index]!)
  // Probe the boundary directly so exact equality does not depend on bisection precision.
  if (fits(measure(threshold))) return full
  let low = first, high = threshold
  for (let iteration = 0; iteration < 48; iteration++) {
    const width = (low.width + high) / 2
    if (width === low.width || width === high) break
    const trial = measure(width)
    if (fits(trial)) low = trial
    else high = width
  }
  return low
}

/** Exact adapter geometry for both endings; no density threshold or gap ratio.
 * Each row gets one comfort, uniformity contribution; each ending pays a fixed alignment penalty.
 * Compare with the preceding rows of this section; prefer alignment on ties. */
export function chooseScoreEndingWidth(short: ScoreSpacingRow, full: ScoreSpacingRow,
  preceding: readonly ScoreSpacingRow[], comfort: ScoreSpacingComfort): ScoreSpacingRow {
  if (short.width >= full.width) return full
  // A rigid tail cannot acquire musical spacing by extending its frame.
  if (!full.gaps.length) return short
  const shortCost = scoreSpacingRows([...preceding, { ...short, ending: true }], comfort).spacingCost
  const fullCost = scoreSpacingRows([...preceding, { ...full, ending: true }], comfort).spacingCost
  return fullCost <= shortCost ? full : short
}

/** Preserve glyph minima and inherited physical stretch as the short option. */
export function inheritedScoreEndingWidth(minimum: number, inherited: number, available: number): number {
  return Math.max(minimum, Math.min(inherited, available))
}


/** Invert the adapter's exact rhythmic measurement to match the section's
 * mean row gap. Only the ending's width varies; glyph geometry is never
 * approximated. The result is bounded by hard minima and the full frame. */
export function fitScoreEndingWidth(minimum: number, inherited: number, full: ScoreSpacingRow,
  preceding: readonly ScoreSpacingRow[], measure: (width: number) => ScoreSpacingRow, comfort: ScoreSpacingComfort): ScoreSpacingRow {
  return fitEnding(minimum, inherited, full, preceding, measure, comfort, false)
}

/** Once a bisection upper endpoint incurs the fixed alignment loss,
 * every narrower endpoint pays it too. If the full row already wins
 * against that loss alone, the remaining probes cannot change the choice. */
export function selectScoreEndingWidth(minimum: number, inherited: number, full: ScoreSpacingRow,
  preceding: readonly ScoreSpacingRow[], measure: (width: number) => ScoreSpacingRow, comfort: ScoreSpacingComfort,
  measureGap?: (width: number) => number | undefined) {
  const short = fitEnding(minimum, inherited, full, preceding, measure, comfort, true, measureGap)
  return chooseScoreEndingWidth(short, full, preceding, comfort)
}

export function scoreEndingProbeWidth(minimum: number, full: number, available = full) {
  const midpoint = (minimum + full) / 2
  return midpoint > minimum && scoreEndingWhitespace(midpoint, available) > 0 ? midpoint : undefined
}

function fitEnding(minimum: number, inherited: number, full: ScoreSpacingRow,
  preceding: readonly ScoreSpacingRow[], measure: (width: number) => ScoreSpacingRow, comfort: ScoreSpacingComfort, compare: boolean,
  measureGap?: (width: number) => number | undefined) {
  if (minimum >= full.width) return full
  const gaps = preceding.flatMap(row => row.gap === undefined ? [] : [row.gap])
  if (!gaps.length || full.gap === undefined) return measure(inheritedScoreEndingWidth(minimum, inherited, full.width))
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
  const reference = Math.max(comfort.minimum ?? comfort.reference, Math.min(comfort.maximum ?? comfort.reference * 1.5, mean))
  if (full.gap <= reference) return full
  const first = measureGap ? undefined : measure(minimum)
  const firstGap = measureGap ? measureGap(minimum) : first!.gap
  if (firstGap === undefined || firstGap >= reference) return first ?? measure(minimum)
  let low = minimum, high = full.width
  // Re-evaluate exact spacing at every step, to the same floating-point
  // precision used by the geometry solvers. This does not prune any plan.
  for (let iteration = 0; iteration < 48; iteration++) {
    const width = (low + high) / 2
    if (width === low || width === high) break
    const gap = measureGap ? measureGap(width) : measure(width).gap
    if (gap! < reference) low = width
    else {
      high = width
      if (compare && full.gaps.length && scoreEndingWhitespace(high, full.available) > 0) {
        const loss = scoreEndingWhitespace(high, full.available) / (1 + preceding.filter(row => row.ending).length)
        if (scoreSpacingRows([...preceding, { ...full, ending: true }], comfort).spacingCost <= loss) return full
        compare = false
      }
    }
  }
  return measure(high)
}
