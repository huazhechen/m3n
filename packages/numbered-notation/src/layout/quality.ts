import { comfortWidthDeviation, scoreWidthVariation } from './comfort-width.js'
import { scoreLayoutConfig } from '../score-layout-config.js'
import { scoreWidthPolicyState, type ScoreFontCostRange } from './width-candidate-policy.js'
import { scoreNumbersEqual } from './row-geometry-cache.js'

/** Dimensionless horizontal quality shared by both notation engines. */
export function scoreLineQuality(densities: readonly number[], lastLineSlack: number) {
  const mean = densities.reduce((sum, value) => sum + value, 0) / Math.max(1, densities.length)
  const variation = Math.sqrt(densities.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, densities.length)) / Math.max(mean, Number.EPSILON)
  // Retain the density diagnostic independently of the physical-spacing
  // objective. A shortened ending uses its actual target frame here.
  const lineStretchPenalty = densities.length < 2 ? 0 : densities.reduce((sum, density, index) => {
    const targetRatio = index === densities.length - 1 ? Math.max(Number.EPSILON, 1 - lastLineSlack) : 1
    return sum + Math.max(0, 1 - 1.5 * density / targetRatio) ** 2
  }, 0) / densities.length
  return { meanLineDensity: mean, lineDensityVariation: variation, lastLineSlack, lineStretchPenalty }
}

/** Readability loss is normalized within the current reading mode range.
 * Generic callers retain the complete default range; the curve is not capped. */
export function scoreNumberedFontCost(width: number, range: ScoreFontCostRange | undefined = scoreWidthPolicyState().fontCostRange) {
  const config = range ?? scoreLayoutConfig.pageWidth
  const minimum = config.minimum, maximum = config.maximum
  return scoreLayoutConfig.costWeights.font * Math.max(0, (width - minimum) / (maximum - minimum)) ** 2
}

/** Break diagnostics and font/overflow costs; final physical spacing is scored separately. */
export function scoreNumberedCost(width: number, densities: readonly number[]) {
  const stretches = densities.map(density => Math.max(0, 1 - density))
  const mean = stretches.reduce((sum, stretch) => sum + stretch, 0) / Math.max(1, stretches.length)
  const lineStretchCost = stretches.reduce((sum, stretch) => sum + stretch ** 2, 0)
  const lineUniformityCost = stretches.reduce((sum, stretch) => sum + (stretch - mean) ** 2, 0)
  const overflowCost = densities.reduce((sum, density) => sum + scoreRowOverflow(density), 0)
  const layoutCost = lineStretchCost + lineUniformityCost + overflowCost
  const fontSizeCost = scoreNumberedFontCost(width)
  return { lineStretchCost, lineUniformityCost, overflowCost, layoutCost, fontSizeCost }
}

export function scoreRowVariation(rowGaps: readonly number[]) {
  const meanRowGap = rowGaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, rowGaps.length)
  const denominator = Math.max(Number.EPSILON, meanRowGap) ** 2
  let deviationSum=0
  for(const gap of rowGaps) {
    const deviation=(gap-meanRowGap)**2/denominator
    deviationSum+=deviation
  }
  const spacingMeanUnevenCost = deviationSum / Math.max(1, rowGaps.length)
  return { meanRowGap, spacingMeanUnevenCost, spacingUnevenCost: scoreLayoutConfig.costWeights.endingGapVariation * spacingMeanUnevenCost }
}

export const scoreRowOverflow = (density: number) => 100 * Math.max(0, density - 1) ** 2

/** Unabsorbed space on a rigid row stretches one span. It contributes only
 * expansion, never an invented interval in the physical gap statistics. */
function expansionLoss(gap: number, upper: number) {
  return (Math.max(0, gap / upper - 1) / (scoreLayoutConfig.page.expansionCostUnitRatio - 1)) ** 2
}

/** Each normalized interval gets one comfort vote, including zero-cost samples.
 * Uniformity compares the rows' inherited rhythmic gaps, so musical variation
 * inside a row does not masquerade as an uneven line break. Normalized
 * variance keeps repeated layouts comparable regardless of row count.
 * With a comfort band, a quarter of its minimum (M/8) is one unit of shortfall.
 * Without a band, callers specify the unweighted unit anchor via tightGap.
 * Expansion is zero at the comfortable maximum and reaches its weight at its configured multiple.
 * Both quadratic curves continue beyond those anchors. */
export function scoreNumberedSpacing(gaps: readonly number[], referenceGap = scoreLayoutConfig.numbered.referenceNoteGap, tightGap = referenceGap / 2, rowGaps: readonly number[] = gaps, comfort?: { minimum: number; maximum: number }, unallocatedWidth = 0) {
  const upper = comfort?.maximum ?? referenceGap * 1.5
  if (!gaps.length) {
    const spacingExpandedCost = scoreLayoutConfig.costWeights.expansion * expansionLoss(unallocatedWidth, upper)
    return { meanRhythmicGap: 0, meanRowRhythmicGap: 0, rowRhythmicGapStandardDeviation: 0, spacingUnevenCost: 0, spacingMeanUnevenCost: 0, spacingCrampedCost: 0, spacingExpandedCost, spacingCost: spacingExpandedCost }
  }
  const lower = comfort?.minimum ?? referenceGap
  const crowdingSpan = comfort ? lower / 4 : lower - tightGap
  let gapSum = 0, deficitSum = 0, deficitSquares = 0, expandedSum = 0
  for (const gap of gaps) {
    gapSum += gap
    const deficit = crowdingSpan > 0 ? Math.max(0, lower - gap) / crowdingSpan : 0
    deficitSum += deficit
    deficitSquares += deficit ** 2
    expandedSum += expansionLoss(gap, upper)
  }
  const meanRhythmicGap = gapSum / gaps.length
  const { meanRowGap, spacingMeanUnevenCost, spacingUnevenCost } = scoreRowVariation(rowGaps)
  // Charge the squared mean shortfall plus a growing share of its variance.
  // At one unit of mean shortfall the full mean-square cost applies.
  const meanDeficit = deficitSum / gaps.length
  const meanSquare = deficitSquares / gaps.length
  const crowding = meanDeficit >= 1 ? meanSquare
    : meanDeficit ** 2 + meanDeficit * (meanSquare - meanDeficit ** 2)
  const spacingCrampedCost = scoreLayoutConfig.costWeights.horizontalCrowding * crowding
  const spacingExpandedCost = scoreLayoutConfig.costWeights.expansion * expandedSum / gaps.length
  return { meanRhythmicGap, meanRowRhythmicGap: meanRowGap,
    rowRhythmicGapStandardDeviation: Math.sqrt(spacingMeanUnevenCost) * Math.abs(meanRowGap), spacingUnevenCost, spacingMeanUnevenCost, spacingCrampedCost, spacingExpandedCost,
    spacingCost: spacingUnevenCost + spacingCrampedCost + spacingExpandedCost }
}

export function scoreNonFinalPageWhitespace(bottom: number, pageHeight: number, margin: number): number {
  const capacity = pageHeight - 2 * margin
  if (!Number.isFinite(pageHeight) || capacity <= 0) return 0
  return scoreLayoutConfig.costWeights.bottomWhitespace * Math.max(0, Math.min(1, (pageHeight - margin - bottom) / capacity))
}

/** The last page can end naturally, including a single-page score. */
export function scoreBottomWhitespace(bottoms: readonly number[], pageHeight: number, margin: number): number {
  let cost = 0
  for (let i = 0; i < bottoms.length - 1; i++) cost += scoreNonFinalPageWhitespace(bottoms[i]!, pageHeight, margin)
  return cost
}

/** Diminishing marginal paper cost, normalized to the first extra page. */
export function scorePageCost(pages: number, weight = scoreWidthPolicyState().pageCostWeight ?? 1) {
  return weight * Math.max(0, Math.sqrt(pages) - 1) / (Math.SQRT2 - 1)
}

export type ScoreSpacingRow = { visualDensityCost?: number; unallocatedWidth?: number; ending?: boolean; gap?: number; gaps: readonly number[]; width: number; available: number }
export type ScoreSpacingComfort = { reference: number; tight: number; minimum?: number; maximum?: number }

type VoltaMeasure = { part?: number; source: { ending?: string } }

function splitsScoreVolta(before: VoltaMeasure, after: VoltaMeasure) {
  return Boolean(before.source.ending && before.part === after.part && before.source.ending === after.source.ending)
}

/** A volta spanning N rows crosses N - 1 boundaries, including page turns. */
export function scoreVoltaSplits<T>(rows: readonly { measures: readonly T[] }[],
  measure: (item: T) => VoltaMeasure) {
  let splits = 0
  for (let i = 1; i < rows.length; i++) {
    const left = rows[i - 1]!.measures.at(-1), right = rows[i]!.measures[0]
    if (left === undefined || right === undefined) continue
    if (splitsScoreVolta(measure(left), measure(right))) splits++
  }
  return splits * scoreLayoutConfig.costWeights.voltaSplit
}

/** The same split charge is available before allocating or engraving rows. */
export function prepareScoreVoltaCost(measures: readonly VoltaMeasure[]) {
  if (!measures.some(measure => measure.source.ending)) return () => 0
  const splits = measures.map((measure, index) => index > 0 && splitsScoreVolta(measures[index - 1]!, measure))
  return (ends: readonly number[]) => {
    let count = 0
    for (let i = 0; i + 1 < ends.length; i++) if (splits[ends[i]!]) count++
    return count * scoreLayoutConfig.costWeights.voltaSplit
  }
}

/** Both adapters rank widths and row plans with full-width rows. The shared row
 * weighting matches ending decisions; shortened drawing frames cannot change rank. */
export function scoreFullWidthSpacing(rows: readonly {
  comfortWidth?: number; availableWidth?: number
  fullWidthVisualDensityCost?: number; visualDensityCost?: number
  fullWidthRhythmicGaps?: readonly number[]; fullWidthRhythmicGap?: number
  rhythmicGaps?: readonly number[]; unitRhythmicGap?: number
}[], comfort: ScoreSpacingComfort, unallocatedWidth?: (index: number) => number) {
  const deviations = rows.map(row => comfortWidthDeviation(row.comfortWidth, row.availableWidth ?? 0))
  return scoreSpacingRows(rows.map((row, index) => ({
    unallocatedWidth: unallocatedWidth?.(index),
    visualDensityCost: row.fullWidthVisualDensityCost ?? row.visualDensityCost,
    gaps: row.fullWidthRhythmicGaps ?? row.rhythmicGaps ?? [],
    gap: row.fullWidthRhythmicGap ?? row.unitRhythmicGap,
    // These are full-frame trials, so alignment whitespace is always zero.
    width: 1, available: 1,
  })), comfort, scoreWidthVariation(deviations))
}

/** Physical compression and sustained visual density can describe the
 * same cluster. Combine them once per row before aggregating across rows. */
export function scoreRowDiscomfort(row: Pick<ScoreSpacingRow, 'gaps' | 'unallocatedWidth' | 'visualDensityCost'>, comfort: ScoreSpacingComfort) {
  const band = comfort.minimum === undefined || comfort.maximum === undefined ? undefined
    : { minimum: comfort.minimum, maximum: comfort.maximum }
  const cost = scoreNumberedSpacing(row.gaps, comfort.reference, comfort.tight, [], band, row.unallocatedWidth)
  // Normalized duration gaps can be short even when music columns are far
  // apart. At half a dense run, restore the full rhythmic penalty. Keep it
  // unchanged for short rows where no eight-column window can be observed.
  const density = row.visualDensityCost
  const unit = scoreLayoutConfig.costWeights.horizontalCrowding
  const relief = density === undefined || row.gaps.length < scoreLayoutConfig.spacing.visualDensity.window - 1
    ? 0 : Math.max(0, .5 - 2 * Math.sqrt(density))
  // Keep the first quarter-unit intact. Discounting only the excess keeps
  // the row cost monotone without changing already comfortable partitions.
  const excess = Math.max(0, cost.spacingCrampedCost - unit / 4)
  const cramped = cost.spacingCrampedCost - relief * excess
  return { cramped: Math.hypot(cramped, density ?? 0), expanded: cost.spacingExpandedCost }
}

/** Each row contributes its own adaptive crowding cost. RMS keeps uniform crowding
 * unchanged while giving isolated crowded rows more influence. */
export function scoreRowCrowding(sumOfSquares: number, rowCount: number) {
  return Math.sqrt(sumOfSquares / Math.max(1, rowCount))
}

/** All horizontal costs share row weighting. A short, sparse ending must have
 * the same comfort vote as a dense row. Whitespace is normalized by ending
 * opportunities, so repeating a score leaves its quality unchanged.
 * Widths and intervals are those actually selected for drawing, not full-width
 * trials. Whitespace uses the same unit scale as spacing comfort. */
export function scoreSpacingRows(rows: readonly ScoreSpacingRow[], comfort: ScoreSpacingComfort, widthVariationCost?: number) {
  const band = comfort.minimum === undefined || comfort.maximum === undefined ? undefined
    : { minimum: comfort.minimum, maximum: comfort.maximum }
  const intervals = rows.flatMap(row => row.gaps)
  const base = scoreNumberedSpacing(intervals, comfort.reference, comfort.tight,
    rows.flatMap(row => row.gap === undefined ? [] : [row.gap]), band)
  let crampedSquares = 0, expanded = 0, whitespace = 0
  for (const row of rows) {
    const cost = scoreRowDiscomfort(row, comfort)
    crampedSquares += cost.cramped ** 2
    expanded += cost.expanded
    whitespace += scoreEndingWhitespace(row.width, row.available)
  }
  const count = Math.max(1, rows.length)
  const spacingCrampedCost = scoreRowCrowding(crampedSquares, count), spacingExpandedCost = expanded / count
  // Only ending opportunities can choose to leave whitespace. Ordinary full
  // rows must not dilute the cost of the one tail in a long score.
  const endingWhitespaceCost = whitespace / Math.max(1, rows.filter(row => row.ending).length)
  // Width selection supplies the full-frame variation. Tail justification
  // compares actual gaps so an extreme stretch on one short row still counts.
  const spacingUnevenCost = widthVariationCost ?? base.spacingUnevenCost
  return { ...base, spacingUnevenCost, spacingCrampedCost, spacingExpandedCost, endingWhitespaceCost,
    spacingCost: spacingUnevenCost + spacingCrampedCost + spacingExpandedCost + endingWhitespaceCost }
}


/** Fixed alignment preference per ending opportunity. The musical interval
 * cost decides whether avoiding excessive stretch earns this alignment penalty. */
export function scoreEndingWhitespace(width: number, available: number): number {
  return width >= available || scoreNumbersEqual(width, available) ? 0 : scoreLayoutConfig.page.endingWhitespaceCost
}
