import { prepareScoreFonts } from '../src/lib/score-fonts'
import { analyzeM3N } from '@m3n/notation'
import { NumberedLayoutTask, NumberedTextMeasurementCache } from '@m3n/numbered-notation'
import { selectBestWidth, exactScoreWidthPolicy, describeScoreWidthSearch } from '@m3n/numbered-notation/layout'
import { readingAuditPolicy } from './lib/reading-audit-policy.mjs'
import { measureNumberedWidth, prepareNumberedWidth } from '@m3n/numbered-notation/width-measurement'

const textMeasurementCache = new NumberedTextMeasurementCache()

/** Reuse installed display faces and measured glyphs across the batch. */
export async function initialize() {
  await prepareScoreFonts()
  textMeasurementCache.synchronizeFonts()
}

export async function search(source, auditLayout = false, prune = !auditLayout, readerMode = 'generic', neighboringRows = true) {
  const started = performance.now()
  const analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid score source')
  const score = analysis.score
  await prepareScoreFonts()
  const reading = readingAuditPolicy(readerMode)
  const settings = { systemCjk: false, neighboringRows, layoutTask: new NumberedLayoutTask(),
    textMeasurementCache: reading ? new NumberedTextMeasurementCache() : textMeasurementCache,
    ...(reading ? { spacingTiers: reading.spacingTiers.numbered } : {}) }
  const searchStarted = performance.now()
  const detailedTimings = auditLayout || Boolean(globalThis.__m3nDetailedLayoutTimings)
  const timings = {}
  const accumulate = partial => {
    for (const [key, value] of Object.entries(partial ?? {}))
      if (typeof value === 'number') timings[key] = key.includes('Maximum') ? Math.max(timings[key] ?? 0, value) : (timings[key] ?? 0) + value
  }
  const result = await selectBestWidth((width, candidatePolicy) => {
    if (globalThis.__m3nTraceWidths) console.log('width-start ' + width)
    try {
      const measured = measureNumberedWidth(score, width, { settings, detailedTimings, candidatePolicy })
      accumulate(measured.candidate.timings)
      if (globalThis.__m3nTraceWidths) console.log('width-done ' + JSON.stringify({width,pages:measured.candidate.pageCount,rows:measured.candidate.rows,ms:measured.candidate.timings.totalMs}))
      return measured.candidate
    } catch (error) { accumulate(error.timings); throw error }
  }, { ...reading, prune: prune && !auditLayout, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: (width, candidatePolicy) => {
      const prepared = prepareNumberedWidth(score, width, { settings, candidatePolicy, detailedTimings })
      return { ...prepared, dispose: () => { try { prepared.dispose() } finally { accumulate(prepared.timings) } } }
    } })
  const searchMs = performance.now() - searchStarted
  const best = (auditLayout ? measureNumberedWidth(score, result.best.width, { settings, auditLayout: true, candidatePolicy: reading }).candidate : result.best)
  return { diagnostics: describeScoreWidthSearch(result, reading?.pageCostWeight), spacingTier: best.spacingTier, bottomWhitespaceCost: best.bottomWhitespaceCost, voltaSplitCost: best.voltaSplitCost, timings, searchStats: result.searchStats, textMeasureCalls: detailedTimings ? timings.textMeasureCalls ?? 0 : undefined,
    textMeasureCacheHits: detailedTimings ? timings.textMeasureCacheHits ?? 0 : undefined,
    searchMs, totalMs: performance.now() - started, width: best.width, pages: best.pageCount, rows: best.rows,
    meanRhythmicGap: best.meanRhythmicGap, spacingUnevenCost: best.spacingUnevenCost, spacingMeanUnevenCost: best.spacingMeanUnevenCost, spacingCrampedCost: best.spacingCrampedCost, spacingExpandedCost: best.spacingExpandedCost, spacingCost: best.spacingCost,
    layoutCost: best.layoutCost, lineStretchCost: best.lineStretchCost, lineUniformityCost: best.lineUniformityCost, fontSizeCost: best.fontSizeCost, verticalCost: best.verticalCost, totalCost: best.totalCost,
    outside: best.outside, overlaps: best.overlaps,
    candidates: result.candidates.map(({ width, pageCount, rows, spacingTier, bottomWhitespaceCost, voltaSplitCost, overflowCost, spacingCost, meanRhythmicGap, spacingUnevenCost, spacingMeanUnevenCost, spacingCrampedCost, spacingExpandedCost, layoutCost, lineStretchCost, lineUniformityCost, fontSizeCost, verticalCost, totalCost, error }) => ({ width, pages: pageCount, rows, spacingTier, bottomWhitespaceCost, voltaSplitCost, overflowCost, spacingCost, meanRhythmicGap, spacingUnevenCost, spacingMeanUnevenCost, spacingCrampedCost, spacingExpandedCost, layoutCost, lineStretchCost, lineUniformityCost, fontSizeCost, verticalCost, totalCost, error })) }
}
