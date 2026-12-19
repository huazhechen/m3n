import type { ScoreMinimumSpacing } from './policy.js'
import type { ScoreWidthCandidatePolicy, ScoreFontCostRange } from './width-candidate-policy.js'
import { exactScoreWidthPolicy } from './width-candidate-policy.js'
export { exactScoreWidthPolicy }
import { scoreNumberedFontCost, scorePageCost } from './quality.js'
import { scoreLayoutConfig } from '../score-layout-config.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import { planScoreRowsForCount } from './row-planning.js'

import { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
export { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
export type WidthMeasurement = {
  minimumSpacing?: ScoreMinimumSpacing; overflowCost?: number
  width: number; error?: undefined; pageCount: number; rows: number; outside: unknown[]; overlaps: unknown[]
  minimumRowGap?: number; naturalHeight?: number; totalCost: number
  lineDensityVariation?: number; meanLineDensity?: number; lineStretchPenalty?: number; lastLineSlack?: number
  lineStretchCost?: number; lineUniformityCost?: number; layoutCost?: number; fontSizeCost?: number; verticalCost?: number; voltaSplitCost?: number; pageTurnCost?: number; bottomWhitespaceCost?: number
  meanRowRhythmicGap?: number; rowRhythmicGapStandardDeviation?: number
  endingWhitespaceCost?: number; meanRhythmicGap?: number; spacingUnevenCost?: number; spacingMeanUnevenCost?: number; spacingCrampedCost?: number; spacingExpandedCost?: number; spacingCost?: number
  timings?: WidthTimings
}
export type WidthFailure = { width: number; error: string } & Partial<Record<Exclude<keyof WidthMeasurement, 'width' | 'error'>, never>>
export type WidthCandidate = WidthMeasurement | WidthFailure
export type WidthSearchStats = {
  strategy: string; requests: number; verifiedWidths: number; skippedWidths: number[]
  widthRange?: ScoreWidthRange
}
export type WidthSearchResult = { candidates: WidthCandidate[]; searchStats: WidthSearchStats }
type MaybePromise<T> = T | Promise<T>
export type MeasureWidth = (width: number, policy?: ScoreWidthCandidatePolicy) => MaybePromise<WidthMeasurement>
export type ScoreWidthRange = Readonly<{ minimum: number; maximum: number; step: number }>

/** Find the first width that can engrave every row without overflow. */
export function minimumScoreWidthForRows(range: ScoreWidthRange, rowCount: number, densityTarget: number,
  candidatesAt: (width: number) => readonly (readonly ScoreLineCandidate[])[]) {
  for (let width = range.minimum; width <= range.maximum; width += range.step) {
    const candidates = candidatesAt(width).map(rows => rows.filter(row => row.density <= 1))
    const ends = planScoreRowsForCount(candidates, densityTarget, rowCount)
    if (ends) return { width, ends }
  }
}

export type WidthSearchOptions = {
  widthRange?: ScoreWidthRange
  pageCostWeight?: number
  fontCostRange?: ScoreFontCostRange
  signal?: { throwIfAborted(): void }; prune?: boolean; candidatePolicy?: ScoreWidthCandidatePolicy
  onBest?: (measurement: WidthMeasurement) => void
  verify?: (width: number, measurement: WidthMeasurement) => MaybePromise<Partial<WidthMeasurement>>
}
const config = scoreLayoutConfig.pageWidth

function widthSearchGrid(range?: ScoreWidthRange) {
  if (!range) return { minimum: widthMinimum, maximum: widthMaximum, step: widthGridStep, coarse: widthCandidates }
  const { minimum, maximum, step } = range
  if (![minimum, maximum, step].every(Number.isSafeInteger) || minimum < widthMinimum || maximum > widthMaximum
    || maximum < minimum || step <= 0 || (maximum - minimum) % step !== 0)
    throw new Error('Invalid score width search range')
  const coarseStep = Math.max(1, Math.ceil(widthStep / step)) * step
  return { minimum, maximum, step,
    coarse: Array.from({ length: Math.floor((maximum - minimum) / coarseStep) + 1 }, (_, index) => minimum + index * coarseStep) }
}

/** Width is the only engraving variable; all candidates use the web defaults. */
export const widthMinimum = config.minimum, widthMaximum = config.maximum, widthStep = config.coarseStep
export const widthGridStep = config.gridStep
export const widthCandidates = Array.from({ length: (widthMaximum - widthMinimum) / widthStep + 1 }, (_, index) => widthMinimum + index * widthStep)
export const widthSearchStrategy = `${widthCandidates.length}-quality-${widthMinimum}-${widthMaximum}-refine-${widthGridStep}-v110-exact-adaptive-plans`
export const isSafeWidthMeasurement = (c: WidthCandidate): c is WidthMeasurement => !c.error && c.pageCount! > 0 && !c.outside!.length && !c.overlaps!.length
export function scoreWidthQuality(candidate: Pick<WidthMeasurement, 'totalCost' | 'pageCount'>, pageCostWeight = 1) {
  return 1 / (1 + candidate.totalCost + scorePageCost(candidate.pageCount, pageCostWeight))
}
// Both notations combine paper, spacing and font costs.
export const compareWidthMeasurements = (a: WidthMeasurement, b: WidthMeasurement, pageCostWeight = 1) => scoreWidthQuality(b, pageCostWeight) - scoreWidthQuality(a, pageCostWeight) || a.width - b.width

// Nonnegative spacing and paper costs give a safe font-plus-page lower bound.
export function widthQualityUpperBound(width: number, fontCostRange?: ScoreFontCostRange) {
  return 1 / (1 + scoreNumberedFontCost(width, fontCostRange))
}
export function widthCannotWin(width: number, best: Pick<WidthMeasurement, 'totalCost' | 'pageCount'> | null, minimumPageCount = 1, pageCostWeight = 1, fontCostRange?: ScoreFontCostRange) {
  return Boolean(best && 1 / (1 / widthQualityUpperBound(width, fontCostRange) + scorePageCost(minimumPageCount, pageCostWeight)) < scoreWidthQuality(best, pageCostWeight))
}

export function chooseBestWidth(candidates: WidthCandidate[], pageCostWeight = 1) {
  // Minimize the combined cost; width is the deterministic final tie breaker.
  return candidates.filter(isSafeWidthMeasurement).sort((a, b) => compareWidthMeasurements(a, b, pageCostWeight))[0] ?? null
}

/** Every competitive grid point is solved once with complete row search. */
export function probeWidthCandidates(measure: MeasureWidth, options: WidthSearchOptions = {}): Promise<WidthSearchResult> {
  return searchWidths(measure, options)
}

async function searchWidths(measure: MeasureWidth, { verify, signal, prune = false, candidatePolicy: suppliedPolicy, onBest, widthRange, pageCostWeight = suppliedPolicy?.pageCostWeight ?? 1, fontCostRange = suppliedPolicy?.fontCostRange }: WidthSearchOptions): Promise<WidthSearchResult> {
  if (!Number.isFinite(pageCostWeight) || pageCostWeight < 0) throw new Error('Invalid score page cost weight')
  if (fontCostRange && (!Number.isFinite(fontCostRange.minimum) || !Number.isFinite(fontCostRange.maximum) || fontCostRange.maximum <= fontCostRange.minimum))
    throw new Error('Invalid score font cost range')
  const candidatePolicy = pageCostWeight === (suppliedPolicy?.pageCostWeight ?? 1) && fontCostRange === suppliedPolicy?.fontCostRange
    ? suppliedPolicy : { ...suppliedPolicy, pageCostWeight, ...(fontCostRange ? { fontCostRange } : {}) }
  const grid = widthSearchGrid(widthRange)
  const candidates: WidthCandidate[] = []
  const skippedWidths: number[] = []
  let requests = 0
  let best: WidthMeasurement | null = null
  let verifiedWidths = 0
  const measureCandidate = (width: number, incumbent: WidthMeasurement | null) => measure(width,
    prune && !verify && incumbent && suppliedPolicy === exactScoreWidthPolicy
      ? { ...candidatePolicy, widthBound: { width: incumbent.width, quality: scoreWidthQuality(incumbent, pageCostWeight) } }
      : candidatePolicy)
  const probe = async (width: number) => {
    signal?.throwIfAborted()
    requests++
    let result: WidthCandidate
    try {
      result = Object.assign({ width }, await measureCandidate(width, best))
      if (verify && isSafeWidthMeasurement(result)) {
        verifiedWidths++
        result = { ...result, ...await verify(width, result) }
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (prune && !verify && error instanceof WidthSearchPruned) { skippedWidths.push(width); return }
      result = { width, error: error instanceof Error ? error.message : String(error) }
    }
    signal?.throwIfAborted()
    candidates.push(result)
    if (isSafeWidthMeasurement(result) && (!best || compareWidthMeasurements(result, best, pageCostWeight) < 0)) { best = result; onBest?.(result) }
  }
  const consider = async (width: number) => {
    signal?.throwIfAborted()
    // Audits intentionally visit every original candidate, including losers.
    if (prune && !verify && widthCannotWin(width, best, 1, pageCostWeight, fontCostRange)) skippedWidths.push(width)
    else await probe(width)
  }
  // Find a strong incumbent at 40px intervals before filling the original
  // 20px grid. A local interval cannot justify discarding other coarse levels.
  const coarseOrder = prune && !verify
    ? [...grid.coarse.filter((_, index) => index % 2 === 0), ...grid.coarse.filter((_, index) => index % 2 === 1)]
    : grid.coarse
  if (prune && !verify && widthRange && suppliedPolicy === exactScoreWidthPolicy) {
    const first = grid.minimum
    await consider(first)
    const earlyMaximum = grid.maximum !== first && chooseBestWidth(candidates, pageCostWeight)?.pageCount !== 1
    if (earlyMaximum) await consider(grid.maximum)
    for (const width of coarseOrder) if (width !== first && (!earlyMaximum || width !== grid.maximum)) await consider(width)
  } else for (const width of coarseOrder) await consider(width)
  // A break can improve abruptly in any interval, including when every coarse
  // candidate failed. Always cover the entire grid for both notations.
  const measured = new Set([...candidates.map(candidate => candidate.width), ...skippedWidths])
  for (let width = grid.minimum; width <= grid.maximum; width += grid.step)
    if (!measured.has(width)) await consider(width)
  return { candidates, searchStats: { strategy: widthSearchStrategy, requests,
    verifiedWidths, skippedWidths, ...(widthRange ? { widthRange } : {}) } }
}

/** Run the common discrete width search and reject a score with no safe candidate. */
export async function selectBestWidth(measure: MeasureWidth, options?: WidthSearchOptions) {
  const result = await probeWidthCandidates(measure, options)
  const best = chooseBestWidth(result.candidates, options?.pageCostWeight ?? options?.candidatePolicy?.pageCostWeight)
  if (!best) {
    const errors = [...new Set(result.candidates.map(candidate => candidate.error).filter(Boolean))]
    throw new Error(`没有可用的排版候选。${errors.length ? ` ${errors.join('；')}` : ''}`)
  }
  return { ...result, best }
}
