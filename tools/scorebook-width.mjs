import { exactScoreWidthPolicy } from '@m3n/numbered-notation/layout'
export { exactScoreWidthPolicy }
import { scoreHorizontalQuality, scoreNumberedFontCost, scorePageCost } from '@m3n/numbered-notation/layout-quality'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'

const config = scoreLayoutConfig.pageWidth

/** Width is the only engraving variable; all candidates use the web defaults. */
export const widthMinimum = config.unit * config.minimumMultiple, widthMaximum = config.unit * config.maximumMultiple, widthStep = config.unit
export const widthCandidates = Array.from({ length: (widthMaximum - widthMinimum) / widthStep + 1 }, (_, index) => widthMinimum + index * widthStep)
export const widthSearchStrategy = `levels-1-${widthCandidates.length}-quality-${widthMinimum}-${widthMaximum}-refine-6-v110-exact-adaptive-plans`
const safe = c => !c.error && c.pageCount > 0 && !c.outside.length && !c.overlaps.length
function spacingLayoutScore(candidate) {
  if (candidate.totalCost !== undefined) return 1 / (1 + candidate.totalCost)
  if (candidate.qualityScore !== undefined) return candidate.qualityScore
  const variation = candidate.lineDensityVariation ?? 0
  const slack = candidate.lastLineSlack ?? 0
  return scoreHorizontalQuality(candidate.width, { lineDensityVariation: variation, lastLineSlack: slack, lineStretchPenalty: candidate.lineStretchPenalty })
}
export function numberedLayoutScore(candidate) {
  const spacingCost = candidate.totalCost ?? 1 / spacingLayoutScore(candidate) - 1
  return 1 / (1 + spacingCost + scorePageCost(candidate.pageCount ?? 1))
}
// Both notations combine paper, spacing and font costs.
export const compareWidthMeasurements = (a, b) => numberedLayoutScore(b) - numberedLayoutScore(a) || a.width - b.width

export class WidthSearchPruned extends Error {}

// Nonnegative spacing and paper costs give a safe font-plus-page lower bound.
export function widthQualityUpperBound(width, numbered) {
  const legacy = (widthMinimum / width) ** 2
  const additive = 1 / (1 + scoreNumberedFontCost(width))
  // Shared averaged scores lack a notation tag: use a bound safe for both.
  return numbered === true ? additive : numbered === false ? legacy : Math.max(legacy, additive)
}
export function widthCannotWin(width, best, minimumPageCount = 1) {
  return Boolean(best && 1 / (1 / widthQualityUpperBound(width, best.totalCost !== undefined ? true : undefined) + scorePageCost(minimumPageCount)) < numberedLayoutScore(best))
}

export function chooseBestWidth(candidates) {
  // Minimize the combined cost; width is the deterministic final tie breaker.
  return candidates.filter(c => safe(c)).sort(compareWidthMeasurements)[0] ?? null
}

/** Cover every 6px interval unless an exact bound proves it cannot win. */
export async function probeWidthCandidates(measure, { verify, signal, prune = false, candidatePolicy, prepareCandidate } = {}) {
  if (prepareCandidate && prune && !verify && candidatePolicy === exactScoreWidthPolicy)
    return probePreparedWidths(prepareCandidate, { signal, candidatePolicy, measure })
  const candidates = []
  const skippedWidths = []
  const estimatedSkippedWidths = []
  let requests = 0
  let best = null
  let verifiedWidths = 0
  const measureCandidate=(width,incumbent)=>measure(width,null,
    prune && !verify && incumbent && candidatePolicy === exactScoreWidthPolicy
      ? {...candidatePolicy,widthBound:{width:incumbent.width,quality:numberedLayoutScore(incumbent)}}
      : candidatePolicy)
  const probe = async width => {
    signal?.throwIfAborted()
    requests++
    let result
    try {
      result = { width, ...await measureCandidate(width, best) }
      if (verify && safe(result)) {
        verifiedWidths++
        result = { ...result, ...await verify(width, result) }
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (prune && !verify && error instanceof WidthSearchPruned) { skippedWidths.push(width); return }
      result = { width, error: error.message }
    }
    signal?.throwIfAborted()
    candidates.push(result)
    if (safe(result) && (!best || compareWidthMeasurements(result, best) < 0)) best = result
  }
  const consider = async width => {
    signal?.throwIfAborted()
    // Audits intentionally visit every original candidate, including losers.
    if (prune && !verify && widthCannotWin(width, best)) skippedWidths.push(width)
    else await probe(width)
  }
  // Find a strong incumbent at 48px intervals before filling the original
  // 24px grid. A local interval cannot justify discarding other coarse levels.
  const coarseOrder = prune && !verify
    ? [...widthCandidates.filter((_, index) => index % 2 === 0), ...widthCandidates.filter((_, index) => index % 2 === 1)]
    : widthCandidates
  for (const width of coarseOrder) await consider(width)
  // A break can improve abruptly in any interval, including when every coarse
  // candidate failed. Always cover the entire grid for both notations.
  const measured = new Set([...candidates.map(candidate => candidate.width), ...skippedWidths])
  for (let width = widthMinimum; width <= widthMaximum; width += widthStep / 4)
    if (!measured.has(width)) await consider(width)
  return { candidates, renderCache: { strategy: widthSearchStrategy, requests,
    uniqueWidths: requests, tierRechecks: 0, hits: 0, verifiedWidths, skippedWidths, estimatedSkippedWidths } }
}

/** Both adapters expose exact horizontal plans and safe combined lower costs.
 * Heuristics choose order only; every omitted width needs its own proof. */
async function probePreparedWidths(prepare, { signal, candidatePolicy, measure }) {
  const pending = [], candidates = [], skippedWidths = []
  let best = null, requests = 0
  const bound = () => best ? { width: best.width, quality: numberedLayoutScore(best) } : undefined
  const cannotWin = item => {
    if (!best || !Number.isFinite(item.lower)) return false
    const scale = Math.max(1, Math.abs(item.lower), 1 / numberedLayoutScore(best))
    const optimistic = 1 / (1 + item.lower - 64 * Number.EPSILON * scale)
    return optimistic < numberedLayoutScore(best)
      || optimistic === numberedLayoutScore(best) && item.width >= best.width
  }
  const complete = async item => {
    try {
      signal?.throwIfAborted()
      if (cannotWin(item) || widthCannotWin(item.width, best)) { skippedWidths.push(item.width); return }
      requests++
      try {
        const incumbent = bound()
        const result = { width: item.width, ...await item.plan.complete(incumbent ? { ...candidatePolicy, widthBound: incumbent } : candidatePolicy) }
        signal?.throwIfAborted()
        candidates.push(result)
        if (safe(result) && (!best || compareWidthMeasurements(result, best) < 0)) best = result
      } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof WidthSearchPruned) skippedWidths.push(item.width)
        else candidates.push({ width: item.width, error: error.message })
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
    for (let width = widthMinimum; width <= widthMaximum; width += widthStep / 4) {
      signal?.throwIfAborted()
      if (widthCannotWin(width, best)) { skippedWidths.push(width); continue }
      let plan
      try { plan = await prepare(width, candidatePolicy) }
      catch {
        signal?.throwIfAborted()
        // Optional preflight failure is not a rejection certificate.
        await complete({ width, lower: -Infinity, plan: { complete: policy => measure(width, null, policy) } })
        continue
      }
      const item = { width, plan, lower: -Infinity, refined: false, completed: false }
      pending.push(item)
      // Long plans amortize global preparation. Short plans keep the usual
      // eager order and reuse the minimum-width plan already prepared here.
      if (width === widthMinimum && plan.rowCount <= 32) {
        const result = await probeWidthCandidates((candidateWidth, incumbent, policy) => candidateWidth === widthMinimum
          ? plan.complete(policy) : measure(candidateWidth, incumbent, policy), { signal, prune: true, candidatePolicy })
        return { ...result, renderCache: { ...result.renderCache, preparedWidths: 1, refinedWidths: 0, preparationPilotRows: 32 } }
      }
      try {
        item.refined = plan.horizontalLowerBound === undefined
        item.lower = item.refined ? plan.lowerBound() : plan.horizontalLowerBound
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
      const item = queue.shift()
      if (!cannotWin(item) && !widthCannotWin(item.width, best) && !item.refined) {
        try { item.lower = item.plan.lowerBound() }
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
    return { candidates, renderCache: { strategy: widthSearchStrategy, requests,
      uniqueWidths: requests, tierRechecks: 0, hits: 0, verifiedWidths: 0, skippedWidths,
      estimatedSkippedWidths: [], preparedWidths: pending.length, refinedWidths: pending.filter(item => item.refined).length, preparationPilotRows: 32 } }
  } finally { for (const item of pending) item.plan?.dispose?.() }
}

/** Run the common discrete width search and reject a score with no safe candidate. */
export async function selectBestWidth(measure, options) {
  const result = await probeWidthCandidates(measure, options)
  const best = chooseBestWidth(result.candidates)
  if (!best) {
    const errors = [...new Set(result.candidates.map(candidate => candidate.error).filter(Boolean))]
    throw new Error(`没有可用的排版候选。${errors.length ? ` ${errors.join('；')}` : ''}`)
  }
  return { ...result, best }
}
