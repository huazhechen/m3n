import type { ScoreSpacingTier } from './policy.js'
import type { ScoreWidthCandidatePolicy, ScoreFontCostRange } from './width-candidate-policy.js'
import { exactScoreWidthPolicy } from './width-candidate-policy.js'
export { exactScoreWidthPolicy }
import { scoreNumberedFontCost, scorePageCost } from './quality.js'
import { scoreLayoutConfig } from '../score-layout-config.js'
import type { ScoreLineCandidate } from './line-breaking.js'
import { planScoreTierForCount } from './tier-breaking.js'

import { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
export { WidthSearchPruned, type WidthTimings } from './width-search-error.js'
export type WidthMeasurement = {
  spacingTier?: ScoreSpacingTier; overflowCost?: number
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
  preparedWidths?: number; refinedWidths?: number; preparationPilotRows?: number
}
export type WidthSearchResult = { candidates: WidthCandidate[]; searchStats: WidthSearchStats }
type MaybePromise<T> = T | Promise<T>
export type MeasureWidth = (width: number, policy?: ScoreWidthCandidatePolicy) => MaybePromise<WidthMeasurement>
export type PreparedWidthCandidate = {
  pilotOccupancy?: () => number
  rowCount?: number; horizontalLowerBound?: number; lowerBound: () => number
  complete: (policy?: ScoreWidthCandidatePolicy) => MaybePromise<WidthMeasurement>; dispose?: () => void
}
export type PrepareWidthCandidate = (width: number, policy?: ScoreWidthCandidatePolicy) => MaybePromise<PreparedWidthCandidate>
export type ScoreWidthRange = Readonly<{ minimum: number; maximum: number; step: number }>

/** Find the first width that can engrave every row without overflow. */
export function minimumScoreWidthForRows(range: ScoreWidthRange, rowCount: number, densityTarget: number,
  candidatesAt: (width: number) => readonly (readonly ScoreLineCandidate[])[]) {
  for (let width = range.minimum; width <= range.maximum; width += range.step) {
    const candidates = candidatesAt(width).map(rows => rows.filter(row => row.density <= 1))
    const ends = planScoreTierForCount(candidates, densityTarget, rowCount)
    if (ends) return { width, ends }
  }
}

export type WidthSearchOptions = {
  iterative?: boolean
  widthRange?: ScoreWidthRange
  pageCostWeight?: number
  fontCostRange?: ScoreFontCostRange
  signal?: { throwIfAborted(): void }; prune?: boolean; candidatePolicy?: ScoreWidthCandidatePolicy; prepareCandidate?: PrepareWidthCandidate
  onBest?: (measurement: WidthMeasurement) => void
  verify?: (width: number, measurement: WidthMeasurement) => MaybePromise<Partial<WidthMeasurement>>
}
type PendingWidth = { width: number; plan?: PreparedWidthCandidate; lower: number; refined?: boolean; completed?: boolean }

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
type WidthGrid = ReturnType<typeof widthSearchGrid>

/** Width is the only engraving variable; all candidates use the web defaults. */
export const widthMinimum = config.minimum, widthMaximum = config.maximum, widthStep = config.coarseStep
export const widthGridStep = config.gridStep
export const widthCandidates = Array.from({ length: (widthMaximum - widthMinimum) / widthStep + 1 }, (_, index) => widthMinimum + index * widthStep)
export const widthSearchStrategy = `levels-1-${widthCandidates.length}-quality-${widthMinimum}-${widthMaximum}-refine-${widthGridStep}-v110-exact-adaptive-plans`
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

/** Reader-only heuristic. A screen can nominate a width but only a full
 * solve can publish it. A failed nomination falls back to the exact grid. */
async function iterativeWidths(measure: MeasureWidth, options: WidthSearchOptions, grid: WidthGrid,
  policy: ScoreWidthCandidatePolicy): Promise<WidthSearchResult | undefined> {
  const { minimum, maximum, step } = grid
  const { pageCostWeight: weight, fontCostRange } = policy
  const wideRange = maximum === config.maximum
  const seen = new Set<string>()
  const keys = new Map<number, object>()
  const candidates: WidthMeasurement[] = []
  let best: WidthMeasurement | undefined
  let confirmed = false
  type Pass = 'representatives' | 'nearby' | 'full'
  const probe = async (width: number, pass: Pass = 'representatives') => {
    options.signal?.throwIfAborted()
    const id = width + ':' + pass
    if (width < minimum || width > maximum || seen.has(id)) return false
    if (best && width !== best.width && widthCannotWin(width, best, 1, weight, fontCostRange)) return false
    seen.add(id)
    const geometryKey = keys.get(width) ?? {}
    keys.set(width, geometryKey)
    const screen = pass === 'representatives'
      ? { kind: pass, protectSinglePage: width === maximum && wideRange, wideRange,
          longScore: wideRange && best && best.rows >= 26 && best.pageCount > 1 && width > minimum && width < maximum }
      : pass === 'nearby' && best ? { kind: pass, width: best.width, rows: best.rows,
          perCount: best.rows < 18 ? undefined : best.rows >= 24 ? 2 : best.totalCost > .6 ? 4 : 1 } : undefined
    let candidate: WidthMeasurement
    try {
      candidate = await measure(width, { ...policy, geometryKey, screen,
        // Permit remeasuring an equal winner despite reciprocal rounding.
        widthBound: best && { width: best.width, quality: scoreWidthQuality(best, weight) * (1 - 1e-10) },
      })
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error instanceof WidthSearchPruned) return false
      throw error
    }
    options.signal?.throwIfAborted()
    if (!isSafeWidthMeasurement(candidate) || !Number.isFinite(candidate.totalCost)) return false
    if (pass === 'full') candidates.push(candidate)
    if (best && compareWidthMeasurements(candidate, best, weight) > 0) return false
    best = candidate
    confirmed = pass === 'full'
    if (confirmed) options.onBest?.(candidate)
    return true
  }

  const half = Math.ceil((maximum - minimum) / step / 2)
  await probe(minimum + half * step)
  // A tall pilot may save a page before reaching the smallest type.
  // Start halfway towards the wide end, then refine around that transition.
  const quarter = Math.floor(half / 2)
  const tall = wideRange && best && best.pageCount >= 3 && best.rows >= 26
  if (tall) await probe(maximum - quarter * step)
  const savedPage = tall && best && best.pageCount <= 2
  if (!savedPage) await probe(maximum)
  // A low-loss multi-page pilot can move straight to its neighbors
  // when the wider page did not save paper and a half-step did not help.
  const settled = () => wideRange && best && best.rows >= 26 && best.pageCount === 2
    && best.totalCost < .5 && best.width === minimum + half * step
  if (!tall && !settled()) await probe(minimum)
  if (!best) return
  const longScore = (c: WidthMeasurement) => c.pageCount > 1 && c.rows >= 18
  // Probe both directions, starting with the largest cost's preferred side.
  const initialStep = savedPage ? 1 : tall ? Math.floor(quarter / 2) : settled() ? quarter : half
  for (let n = initialStep; n >= 1; n = Math.floor(n / 2)) {
    if ((n === 1 && longScore(best)) || (n < quarter && settled())) break
    const start = best.width
    const narrower = Math.max(best.fontSizeCost ?? 0, best.bottomWhitespaceCost ?? 0,
      best.spacingExpandedCost ?? 0, scorePageCost(best.pageCount, weight))
    const wider = Math.max(best.spacingCrampedCost ?? 0, best.verticalCost ?? 0,
      best.spacingUnevenCost ?? 0, best.pageTurnCost ?? 0)
    const jump = (narrower >= wider ? -n : n) * step
    await probe(start + jump)
    await probe(start - jump)
    if (!tall && start !== best.width) await probe(2 * best.width - start)
  }

  // Once the page count drops, probe back towards larger type before
  // walking the grid. A failed jump leaves both adjacent probes intact.
  if (savedPage && best.totalCost < 1.5 * scoreNumberedFontCost(best.width, fontCostRange))
    await probe(best.width - Math.floor(quarter / 2) * step, 'nearby')
  const center = best.width
  if (longScore(best)) {
    const refine = (width: number) => probe(width, 'nearby')
    await refine(center)
    for (const delta of [-step, step]) {
      let width = center + delta
      while (await refine(width)) width += delta
    }
    // Discrete line breaks can separate two useful widths by a losing one.
    if (best.width < center && best.verticalCost === 0 && (best.fontSizeCost ?? 0) < best.totalCost * 2 / 3)
      await refine(best.width - 2 * step)
    if (center !== minimum && best.width === center && best.totalCost > Math.max(.5, scoreNumberedFontCost(center, fontCostRange) * 1.5)) {
      const stride = ((best.verticalCost ?? 0) > (best.spacingCrampedCost ?? 0) ? 4 : 3) * step
      for (let width = center + stride; width < maximum; width += stride) await refine(width)
      const alternate = best.width
      if (alternate !== center) {
        await refine(alternate - step)
        await refine(alternate + step)
      }
    }
    await probe(best.width, 'full')
  } else {
    await probe(center, 'full')
    for (const delta of [-step, step]) {
      const screen = best.pageCount === 1 && (best.fontSizeCost ?? 0) > .4
      if (await probe(center + delta, screen ? 'nearby' : 'full')) {
        if (screen) await probe(center + delta, 'full')
        await probe(center + 2 * delta, 'full')
      }
    }
  }
  // Screening orders the work only. A different row count can win beyond
  // a losing neighbor. Only a proven lower bound can exclude a grid point.
  if (!confirmed) return
  for (let width = minimum; width <= maximum; width += step) {
    await probe(width, 'full')
    // No later pass can reuse this width's row geometry.
    keys.delete(width)
  }
  const skippedWidths: number[] = []
  // Only fully solved widths count toward audit coverage.
  const solved = new Set(candidates.map(candidate => candidate.width))
  for (let width = minimum; width <= maximum; width += step) if (!solved.has(width)) skippedWidths.push(width)
  return { candidates, searchStats: { strategy: 'iterative-reader', requests: seen.size,
    verifiedWidths: 0, skippedWidths, widthRange: options.widthRange } }
}

/** Complete grid by default. Only the live reader opts into screening. */
export function probeWidthCandidates(measure: MeasureWidth, options: WidthSearchOptions = {}): Promise<WidthSearchResult> {
  return searchWidths(measure, options)
}

async function searchWidths(measure: MeasureWidth, { iterative, verify, signal, prune = false, candidatePolicy: suppliedPolicy, prepareCandidate, onBest, widthRange, pageCostWeight = suppliedPolicy?.pageCostWeight ?? 1, fontCostRange = suppliedPolicy?.fontCostRange }: WidthSearchOptions, pilotWidth?: number): Promise<WidthSearchResult> {
  if (!Number.isFinite(pageCostWeight) || pageCostWeight < 0) throw new Error('Invalid score page cost weight')
  if (fontCostRange && (!Number.isFinite(fontCostRange.minimum) || !Number.isFinite(fontCostRange.maximum) || fontCostRange.maximum <= fontCostRange.minimum))
    throw new Error('Invalid score font cost range')
  const candidatePolicy = pageCostWeight === (suppliedPolicy?.pageCostWeight ?? 1) && fontCostRange === suppliedPolicy?.fontCostRange
    ? suppliedPolicy : { ...suppliedPolicy, pageCostWeight, ...(fontCostRange ? { fontCostRange } : {}) }
  const grid = widthSearchGrid(widthRange)
  if (iterative && widthRange && prune && !verify && suppliedPolicy === exactScoreWidthPolicy) {
    try {
      const result = await iterativeWidths(measure, { signal, onBest, widthRange }, grid, candidatePolicy ?? exactScoreWidthPolicy)
      if (result) return result
    } catch {
      signal?.throwIfAborted()
      // A failed screen cannot exclude other widths. Retry with all plans.
    }
  }
  if (prepareCandidate && prune && !verify && suppliedPolicy === exactScoreWidthPolicy)
    return probePreparedWidths(prepareCandidate, { signal, candidatePolicy: candidatePolicy ?? exactScoreWidthPolicy, measure, onBest, grid, widthRange })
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
    const first = pilotWidth ?? grid.minimum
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

/** Use the first tier's minimum-gap load to prioritize a width. Page area
 * scales quadratically with width. Leave extra space on tall single-page plans for
 * attachments and comfortable gaps. This estimate never excludes a width. */
function firstProbe(grid: WidthGrid, plan: PreparedWidthCandidate) {
  if (!plan.pilotOccupancy || (plan.rowCount ?? 0) < 9) return grid.minimum
  let load
  try { load = plan.pilotOccupancy() } catch { return grid.minimum }
  if (!Number.isFinite(load) || load <= 2 / 3) return grid.minimum
  const pages = Math.ceil(load * (grid.minimum / grid.maximum) ** 2)
  const occupancy = pages === 1 && (plan.rowCount ?? 0) >= 14 ? .625 : .75
  // Minimum-gap occupancy omits unpositioned attachments. Give multi-page
  // pilots at least the middle frame so the first incumbent is less likely
  // to pay for an avoidable extra page.
  const initial = pages > 1 ? config.middle : (grid.minimum + config.middle) / 2
  const target = Math.max(grid.minimum, initial, grid.minimum * Math.sqrt(load / (occupancy * pages)))
  const step = Math.max(1, Math.round(config.coarseStep / grid.step)) * grid.step
  return Math.min(grid.maximum, grid.minimum + Math.round((target - grid.minimum) / step) * step)
}

/** Both adapters expose exact horizontal plans and safe combined lower costs.
 * Heuristics choose order only; every omitted width needs its own proof. */
async function probePreparedWidths(prepare: PrepareWidthCandidate, { signal, candidatePolicy, measure, onBest, grid, widthRange }: { signal?: { throwIfAborted(): void }; candidatePolicy: ScoreWidthCandidatePolicy; measure: MeasureWidth; onBest?: WidthSearchOptions['onBest']; grid: WidthGrid; widthRange?: ScoreWidthRange }): Promise<WidthSearchResult> {
  const pageCostWeight = candidatePolicy.pageCostWeight ?? 1, fontCostRange = candidatePolicy.fontCostRange
  const pending: PendingWidth[] = [], candidates: WidthCandidate[] = [], skippedWidths: number[] = []
  let best: WidthMeasurement | null = null, requests = 0
  const bound = () => best ? { width: best.width, quality: scoreWidthQuality(best, pageCostWeight) } : undefined
  const cannotWin = (item: PendingWidth) => {
    if (!best || !Number.isFinite(item.lower)) return false
    const scale = Math.max(1, Math.abs(item.lower), 1 / scoreWidthQuality(best, pageCostWeight))
    const optimistic = 1 / (1 + item.lower - 64 * Number.EPSILON * scale)
    return optimistic < scoreWidthQuality(best, pageCostWeight)
      || optimistic === scoreWidthQuality(best, pageCostWeight) && item.width >= best.width
  }
  const complete = async (item: PendingWidth) => {
    try {
      signal?.throwIfAborted()
      if (cannotWin(item) || widthCannotWin(item.width, best, 1, pageCostWeight, fontCostRange)) { skippedWidths.push(item.width); return }
      requests++
      try {
        const incumbent = bound()
        const result = Object.assign({ width: item.width }, await item.plan!.complete(incumbent ? { ...candidatePolicy, widthBound: incumbent } : candidatePolicy))
        signal?.throwIfAborted()
        candidates.push(result)
        if (isSafeWidthMeasurement(result) && (!best || compareWidthMeasurements(result, best, pageCostWeight) < 0)) { best = result; onBest?.(result) }
      } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof WidthSearchPruned) skippedWidths.push(item.width)
        else candidates.push({ width: item.width, error: error instanceof Error ? error.message : String(error) })
      }
    } finally {
      // Completed and proven-losing widths must not retain suspended rows
      // while the remaining exact candidates are evaluated.
      item.completed = true
      const plan = item.plan
      item.plan = undefined
      plan?.dispose?.()
    }
  }
  try {
    for (let width = grid.minimum; width <= grid.maximum; width += grid.step) {
      signal?.throwIfAborted()
      if (widthCannotWin(width, best, 1, pageCostWeight, fontCostRange)) { skippedWidths.push(width); continue }
      let plan
      try { plan = await prepare(width, candidatePolicy) }
      catch {
        signal?.throwIfAborted()
        // Optional preflight failure is not a rejection certificate.
        await complete({ width, lower: -Infinity, plan: { lowerBound: () => -Infinity, complete: policy => measure(width, policy) } })
        continue
      }
      const item: PendingWidth = { width, plan, lower: -Infinity, refined: false, completed: false }
      pending.push(item)
      // Long plans amortize global preparation. Short plans keep the usual
      // eager order and reuse the minimum-width plan already prepared here.
      if (width === grid.minimum && plan.rowCount !== undefined && plan.rowCount <= 32) {
        const result = await searchWidths((candidateWidth, policy) => candidateWidth === grid.minimum
          ? plan.complete(policy) : measure(candidateWidth, policy), { signal, prune: true, candidatePolicy: exactScoreWidthPolicy, pageCostWeight, fontCostRange, onBest, widthRange }, firstProbe(grid, plan))
        return { ...result, searchStats: { ...result.searchStats, preparedWidths: 1, refinedWidths: 0, preparationPilotRows: 32 } }
      }
      try {
        item.refined = plan.horizontalLowerBound === undefined
        item.lower = item.refined ? plan.lowerBound() : plan.horizontalLowerBound!
      } catch {
        signal?.throwIfAborted()
        // Complete the exact prepared plan when an initial bound is unavailable.
        item.refined = true
      }
    }
    // Lower bounds provide a cheap priority, but need not predict the winner.
    const queue = pending.filter(item => !item.completed)
    while (queue.length) {
      signal?.throwIfAborted()
      queue.sort((a, b) => a.lower - b.lower || a.width - b.width)
      const item = queue.shift()!
      if (!cannotWin(item) && !widthCannotWin(item.width, best, 1, pageCostWeight, fontCostRange) && !item.refined) {
        try { item.lower = item.plan!.lowerBound() }
        catch {
          signal?.throwIfAborted()
          // A failed bound is not proof that the exact layout is invalid.
          await complete(item)
          continue
        }
        item.refined = true
        queue.push(item)
        continue
      }
      await complete(item)
    }
    return { candidates, searchStats: { strategy: widthSearchStrategy, requests,
      verifiedWidths: 0, skippedWidths,
      ...(widthRange ? { widthRange } : {}),
      preparedWidths: pending.length, refinedWidths: pending.filter(item => item.refined).length, preparationPilotRows: 32 } }
  } finally { for (const item of pending) item.plan?.dispose?.() }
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
