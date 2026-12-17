import type { ScoreDocument } from '@m3n/notation'
import type { NativeRenderOptions } from './native-layout-model.js'
import type { ScoreWidthCandidatePolicy, WidthMeasurement, WidthTimings, PreparedWidthCandidate } from './layout/index.js'
export type NumberedWidthOptions = {
  onPrepared?: (prepared: PreparedNumberedNotationScore) => void
  auditLayout?: boolean; candidatePolicy?: ScoreWidthCandidatePolicy; detailedTimings?: boolean
  signal?: { throwIfAborted(): void }; paged?: boolean
  settings?: Partial<NativeRenderOptions>; host?: HTMLElement; afterMount?: (host: HTMLElement) => void
}
type NumberedMeasurement = { candidate: WidthMeasurement & { timings: WidthTimings }; prepared: PreparedNumberedNotationScore }
import { withScoreWidthCandidatePolicy } from '@m3n/numbered-notation/layout'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { PreparedNumberedNotationScore } from '@m3n/numbered-notation'
import { WidthSearchPruned } from './layout/width-search.mjs'
import { inspectScorePages } from '@m3n/numbered-notation/audit'

/** One candidate measurement for reader and layout audits. Fonts are
 * prepared once by the caller. Production reads layout metadata only; opt-in
 * audits mount SVG without changing the layout or its avoidance constraints.
 * Summary timings stay enabled; hot-path engine counters are opt-in, or on
 * by default for audits. They do not participate in layout decisions. */
export function measureNumberedWidth(documentScore: ScoreDocument,width: number,options: NumberedWidthOptions={}): NumberedMeasurement {
  return withScoreWidthCandidatePolicy(options.candidatePolicy,()=>measureNumberedWidthScoped(documentScore,width,options))
}
/** Exact horizontal preflight; completion reuses the prepared plans. */
export function prepareNumberedWidth(documentScore: ScoreDocument, width: number, options: NumberedWidthOptions = {}): PreparedWidthCandidate & { timings?: Record<string, number> } {
  const settings = { ...options.settings, width, pageMargin: options.settings?.pageMargin ?? 0 }
  const timings: Record<string, number> | undefined = options.detailedTimings ? {} : undefined
  const deferred = withScoreWidthCandidatePolicy(options.candidatePolicy, () => PreparedNumberedNotationScore.prepareMeasurement(documentScore, settings, timings))
  return {
    timings,
    pilotOccupancy: deferred.pilotOccupancy,
    rowCount: deferred.rowCount,
    horizontalLowerBound: deferred.horizontalLowerBound,
    lowerBound: () => withScoreWidthCandidatePolicy(options.candidatePolicy, deferred.lowerBound),
    dispose: deferred.dispose,
    complete: candidatePolicy => withScoreWidthCandidatePolicy(candidatePolicy, () => {
      const preparedCandidate = deferred.complete()
      return measureNumberedWidthScoped(documentScore, width, { ...options, preparedCandidate }).candidate
    }),
  }
}
function measureNumberedWidthScoped(documentScore: ScoreDocument, width: number, { settings = {}, host, afterMount, onPrepared, paged = true, signal, auditLayout = false, detailedTimings = auditLayout, preparedCandidate }: NumberedWidthOptions & { preparedCandidate?: PreparedNumberedNotationScore } = {}): NumberedMeasurement {
  signal?.throwIfAborted()
  const started = performance.now(), timings: Record<string, number> = {}
  let prepared
  try {
    const options = { ...settings, width, pageMargin: settings.pageMargin ?? 0 }
    const layoutTimings = detailedTimings ? timings : undefined
    prepared = preparedCandidate ?? (auditLayout
      ? new PreparedNumberedNotationScore(documentScore, options, layoutTimings)
      : PreparedNumberedNotationScore.measure(documentScore, options, layoutTimings))
  }
  catch (error) {
    if (error instanceof WidthSearchPruned) {
      timings.layoutMs = performance.now() - started
      timings.totalMs = timings.layoutMs
      error.timings = { ...error.timings, ...timings }
    }
    throw error
  }
  signal?.throwIfAborted()
  timings.layoutMs = performance.now() - started
  onPrepared?.(prepared)
  const quality = prepared.quality
  const metadata = {
    width, minimumSpacing: prepared.minimumSpacing, overflowCost: quality.overflowCost, minimumRowGap: prepared.minimumCoreGap, lineDensityVariation: quality.lineDensityVariation,
    meanRhythmicGap: quality.meanRhythmicGap, meanRowRhythmicGap: quality.meanRowRhythmicGap,
    rowRhythmicGapStandardDeviation: quality.rowRhythmicGapStandardDeviation, spacingUnevenCost: quality.spacingUnevenCost,
    spacingMeanUnevenCost: quality.spacingMeanUnevenCost, spacingCrampedCost: quality.spacingCrampedCost,
    spacingExpandedCost: quality.spacingExpandedCost, endingWhitespaceCost: quality.endingWhitespaceCost, spacingCost: quality.spacingCost,
    lineStretchCost: quality.lineStretchCost, lineUniformityCost: quality.lineUniformityCost,
    layoutCost: quality.layoutCost, fontSizeCost: quality.fontSizeCost, verticalCost: quality.verticalCost, voltaSplitCost: quality.voltaSplitCost, pageTurnCost: quality.pageTurnCost, bottomWhitespaceCost: quality.bottomWhitespaceCost,
    totalCost: quality.totalCost, lastLineSlack: quality.lastLineSlack,
    lineStretchPenalty: quality.lineStretchPenalty, meanLineDensity: quality.meanLineDensity,
  }
  if (!auditLayout) {
    const candidate: WidthMeasurement & { timings?: WidthTimings } = { ...metadata, pageCount: paged ? prepared.pageCount : 1, rows: prepared.systemCount,
      outside: [], overlaps: [] }
    if (!paged || prepared.pageCount === 1) {
      const heightStarted = performance.now()
      candidate.naturalHeight = prepared.continuousHeight(settings.coreGap)
      timings.continuousHeightMs = performance.now() - heightStarted
    }
    timings.totalMs = performance.now() - started
    return { candidate: { ...candidate, timings: { ...timings } }, prepared }
  }
  const ownsHost = !host
  host ??= document.createElement('div')
  if (ownsHost) {
    host.style.cssText = `position:absolute;left:${scoreLayoutConfig.rendering.auditOffscreenPosition}px;top:0`
    document.body.append(host)
  }
  const mount = (markup: string) => {
    const started = performance.now()
    host.innerHTML = markup
    afterMount?.(host)
    return { pages: [...host.querySelectorAll<SVGSVGElement>(':scope > svg')], ms: performance.now() - started }
  }
  let continuousTimings: Record<string, number> | undefined
  try {
    let stage = performance.now()
    const markup = (paged ? prepared.renderPaged(settings.coreGap) : prepared.renderContinuous(settings.coreGap)).join('')
    timings.svgRenderMs = performance.now() - stage
    const mounted = mount(markup), pages = mounted.pages
    timings.svgMountMs = mounted.ms
    const candidate: WidthMeasurement & { timings: WidthTimings } = { ...metadata, timings, pageCount: pages.length,
      rows: pages.reduce((sum, svg) => sum + svg.querySelectorAll('g.system').length, 0),
      ...inspectScorePages(pages, timings) }
    if (!paged && pages.length === 1) candidate.naturalHeight = pages[0]!.viewBox.baseVal.height
    if (paged && pages.length === 1 && !candidate.outside.length && !candidate.overlaps.length) {
      stage = performance.now()
      const savedMarkup = pages[0]!.outerHTML
      const continuousStarted = performance.now(), continuous: Record<string, number> = {}
      const markup = prepared.renderContinuous().join('')
      continuous.svgRenderMs = performance.now() - continuousStarted
      const mounted = mount(markup)
      continuous.svgMountMs = mounted.ms
      const geometry = inspectScorePages(mounted.pages, continuous)
      continuous.totalMs = performance.now() - continuousStarted
      candidate.outside.push(...geometry.outside)
      candidate.overlaps.push(...geometry.overlaps)
      if (!geometry.outside.length && !geometry.overlaps.length) candidate.naturalHeight = mounted.pages[0]!.viewBox.baseVal.height
      host.innerHTML = savedMarkup
      timings.continuousMs = performance.now() - stage
      continuousTimings = continuous
    }
    timings.totalMs = performance.now() - started
    // Prepared layouts may be rendered again later; keep this measurement immutable.
    candidate.timings = { ...timings, ...(continuousTimings ? { continuous: { ...continuousTimings } } : {}) }
    return { candidate, prepared }
  } finally { if (ownsHost) host.remove() }
}
