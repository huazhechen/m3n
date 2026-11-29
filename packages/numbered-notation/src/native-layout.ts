import { scoreTierDensityTarget } from './layout/tier-breaking.js'
import { ScoreBreakPlanCache, ScoreRowGeometryCache } from './layout/row-geometry-cache.js'
import { scoreWidthPolicyState } from './layout/width-candidate-policy.js'
import { type NativeGapTrial, type NativePageTrialCache } from './native-page-trial.js'
import { orderScoreSpacingTrials, compareScoreSpacingTrials, scoreSpacingTrialPageCeiling, scoreWidthCandidateCanWin, scoreWidthCandidatePageCeiling } from './layout/spacing-trials.js'
import { startsNativeSection, nativeRowIdentity, breakMeasures } from './native-line-graph.js'
import { repaginateNativeLayout, positionNativeLayout } from './native-layout-pagination.js'
import { relationsFor, reserveInstrumentalEndpoints } from './native-relation-plan.js'
import { cacheNativeArcObstacles, releaseNativeArcObstacles } from './native-arc.js'
import { captureNativeRowHorizontal, restoreNativeRowHorizontal, captureNativeRow, restoreNativeRow, restoreNativeRowRelations } from './native-row-cache.js'
import { nativeRowGeometry, nativeRowCoreLowerBound } from './native-row-geometry.js'
import { scoreVerticalSpacing, scoreFixedVerticalSpacing, scoreBarlineGap } from './layout/policy.js'
import { SCORE_NUMBER_FONT } from './font-family.js'
import { scoreNumberedFontCost, scorePageCost } from './layout/quality.js'
import { nativeLayoutQuality } from './native-quality.js'
import { fontDesignMeasurer } from './font-design.js'
import { hasPassKeys } from '@m3n/notation'
import { A4_CONTENT_ASPECT_RATIO } from '@m3n/notation'
import { keyedDisplayPerformance } from './display-performance.js'
import { nativeBarInk, nativeLaneBarPositions } from './native-bars.js'
import { nativeHeaderGap, nativeStyle } from './native-style.js'
import { isNativeMeasureNumber, placeNativeNavigation, placeNativeBarLabels } from './native-system-labels.js'
import { placeNativeVoltas } from './native-volta-layout.js'
import { cacheNativeLyricHeights, releaseNativeLyricHeights, type NativeLyricHeightCache, placeNativeLyrics } from './native-lyrics.js'
import { cacheNativeHairpins, releaseNativeHairpins, nativeHairpinSegments } from './native-hairpin.js'
import { cacheNativeTuplets, releaseNativeTuplets } from './native-tuplet.js'
import { placeNativeRelation } from './native-relations.js'
import { nativeMarkStack, nativeInnerMark, nativeMarkRank, nativeMarkInk } from './native-marks.js'
import { nativeSvgPieces } from './native-ink.js'
import { placeNativeAnnotations, nativeRegionTop, type NativeRegion } from './native-annotations.js'
import { type ScoreDocument } from '@m3n/notation'
import { prepareScorePagination, type ScorePageBlock } from './layout/pagination.js'
import { nativeHeaderGeometry, type NativeHeaderPreparation } from './native-header.js'
import { type ScoreLineCandidate } from './layout/line-breaking.js'
export { wrapNativeText } from './native-header.js'
import { cacheNativeHorizontal, type NativeHorizontalTemplates, measureNativeHorizontal, nativeHorizontalSpacing, nativeRhythmicSpacing, nativeLastLineWidth, placeNativeHorizontal } from './native-horizontal.js'
import { CanvasTextMeasurer, DefaultTextMeasurer, NumberedTextMeasurementCache, type TextMeasurer } from './native-measure.js'
import { projectNativeScore, cloneNativeProjection, NativePlacementWorkspace, type NativeGlyph, type NativeColumn, type NativeMeasure, type NativeProjection } from './native-model.js'
import { placeNativeLanes, nativeLanePieces } from './native-lanes.js'
import { nativeVoiceConnectorSvg } from './native-voice-connector.js'
import { placedNativeControlInk } from './native-controls.js'
import { nativeCoreInkBox, nativeSystemCore } from './native-core.js'
import { scoreCorePageCostCanWin, scoreCorePageLowerBound, scorePageFeasibility } from './layout/height-feasibility.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { proxyScoreWidthInk, scoreWidthProxyKey } from './layout/width-geometry-proxy.js'
import type { NativeInk } from './native-ink.js'

export type { NativeRenderOptions, NativeRelation, NativeLane, NativeSystem, NativePage, NativeLayout } from './native-layout-model.js'
import type { NativeRenderOptions, NativeRelation, NativeSystem, NativeLayout } from './native-layout-model.js'

function validate(options: NativeRenderOptions) {
  if (options.transpose !== undefined && !Number.isInteger(options.transpose)) throw new Error('谱面移调必须为整数半音数。')
  if (options.tempoScale !== undefined && (!Number.isFinite(options.tempoScale) || options.tempoScale <= 0)) throw new Error('显示速度倍率必须为正有限数值。')
  if (!Number.isFinite(options.width)) throw new Error('简谱宽度必须为有限数值。')
  for (const value of [options.pageMargin, options.coreGap]) if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new Error('简谱页边距和行距必须为非负有限数值。')
  if (options.minimumNoteGap !== undefined && (!Number.isFinite(options.minimumNoteGap) || options.minimumNoteGap < 0)) throw new Error('最小音符间距必须为非负有限数值。')
  if (options.lineBreakMinimumNoteGap !== undefined && !nativeStyle.noteGapCandidates.includes(options.lineBreakMinimumNoteGap)) throw new Error('断行档位必须为8、12或16。')
  if (options.wrapWidthRatio !== undefined && (!Number.isFinite(options.wrapWidthRatio) || options.wrapWidthRatio <= 0 || options.wrapWidthRatio > 1)) throw new Error('wrapWidthRatio 必须大于 0 且不大于 1。')
}

type NativeRelationPlan = Array<Omit<NativeRelation, 'first' | 'last'> & { first: number; last: number }>
type NativeLayoutPreparation = { workspaces?: WeakMap<NativeProjection, NativePlacementWorkspace>; canvas?:CanvasRenderingContext2D; runtimeMeasurer?:{timings?:Record<string,number>;value:TextMeasurer}; lyricHeights?:NativeLyricHeightCache; projection?: NativeProjection; expanded?: ReturnType<typeof keyedDisplayPerformance>; header: NativeHeaderPreparation; commonHeader?: NativeHeaderPreparation; relations?: NativeRelationPlan
  proxyRows?:Map<string,{left:number;right:number;block:ScorePageBlock}>
  feasibilityWitnesses?:Map<string,{ends?:number[]}>; horizontalTemplates?:Map<string,NativeHorizontalTemplates>; lineGraphs?: Map<string,Map<string,ScoreLineCandidate[][]>>; spacings?: Map<string,ReturnType<typeof nativeHorizontalSpacing>>
  arcLeading?:Map<string,number>; fixedCoreBounds?:Map<string,ScorePageBlock>; fixedRowBounds?:Map<string,ScorePageBlock>; unitGaps?: Map<string,ReturnType<typeof nativeRhythmicSpacing>>; measuredProjections?: Map<string, NativeProjection>; rowMinimums?: Map<string, Map<string, number>>
}

/** One selection/export task, with immutable score inputs. Only unplaced
 * preparation is shared: every candidate/trial still owns its placement state.
 * A new task starts empty; changes in fonts, measurer or notation settings
 * cannot reuse a previous preparation. */
export class NativeLayoutTask {
  private readonly scores = new WeakMap<ScoreDocument, Map<string, {
    cache: NumberedTextMeasurementCache; revision: number; measurer?: TextMeasurer
    preparation: NativeLayoutPreparation; headers: Map<string, NativeHeaderPreparation>; width?: number
  }>>()
  preparationFor(document: ScoreDocument, options: NativeRenderOptions, cache: NumberedTextMeasurementCache): NativeLayoutPreparation {
    let variants = this.scores.get(document)
    if (!variants) { variants = new Map(); this.scores.set(document, variants) }
    const key = JSON.stringify([options.systemCjk ?? false, options.fixedDo ?? false, options.transpose ?? 0, options.tempoScale ?? 1, options.includeBass ?? true])
    let entry = variants.get(key)
    if (!entry || entry.cache !== cache || entry.revision !== cache.revision || entry.measurer !== options.textMeasurer) {
      entry = { cache, revision: cache.revision, measurer: options.textMeasurer, preparation: { header: new Map() }, headers: new Map() }
      variants.set(key, entry)
    }
    const width = Math.max(nativeStyle.minimumWidth, Math.round(options.width))
    if (entry.width !== width) {
      // These results contain the current width's candidate graph / gaps.
      // Keep only that width; completed layouts own their geometry, while a
      // revisited width can rebuild from the immutable horizontal preparation.
      entry.preparation.lineGraphs?.clear()
      entry.preparation.unitGaps?.clear()
      entry.preparation.fixedRowBounds?.clear()
      entry.width = width
    }
    const headerKey = JSON.stringify([width, options.pageMargin ?? nativeStyle.defaultPageMargin])
    let header = entry.headers.get(headerKey)
    if (!header) { header = new Map(); entry.headers.set(headerKey, header) }
    entry.preparation.header = header
    return entry.preparation
  }
}

export function layoutNativeScore(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>, minimumQuality?: number, maximumPageCount?: number): NativeLayout {
  return selectNativeLayout(document, supplied, timings, minimumQuality, maximumPageCount, false)
}

/** Measurement publishes detached geometry and metadata, never arena glyphs. */
export function measureNativeLayout(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>, minimumQuality?: number, maximumPageCount?: number) {
  const layout = selectNativeLayout(document, supplied, timings, minimumQuality, maximumPageCount, true)
  return { quality: nativeLayoutQuality(layout), pageCount: layout.pages.length, systemCount: layout.systems.length,
    width: layout.options.width, margin: layout.margin, pagination: layout.pagination }
}

function selectNativeLayout(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined,
  minimumQuality: number | undefined, maximumPageCount: number | undefined, measurement: boolean): NativeLayout {
  const prepared = prepareNativeLayoutSelection(document, supplied, timings, minimumQuality, maximumPageCount, measurement)
  try { return prepared.complete() } finally { prepared.dispose() }
}

/** Horizontal plans retain unplaced immutable projections until completed. */
function prepareNativeLayoutSelection(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined,
  minimumQuality: number | undefined, maximumPageCount: number | undefined, measurement: boolean) {
  validate(supplied)
  // Every component of totalCost is nonnegative, so no layout can exceed 1.
  if (minimumQuality !== undefined && minimumQuality > 1)
    throw Object.assign(new Error('Width cannot improve the horizontal total cost'), {code: 'M3N_WIDTH_QUALITY_PRUNED'})
  const cache = supplied.textMeasurementCache ?? new NumberedTextMeasurementCache()
  if (cache.synchronizeFonts() && timings) timings.textMeasureCacheResets = (timings.textMeasureCacheResets ?? 0) + 1
  supplied = { ...supplied, numericLayout: true, textMeasurementCache: cache }
  const taskPreparationStarted = timings ? performance.now() : 0
  const preparation:NativeLayoutPreparation = supplied.layoutTask?.preparationFor(document, supplied, cache) ?? { header: new Map() }
  if (timings) timings.taskPreparationMs = (timings.taskPreparationMs ?? 0) + performance.now() - taskPreparationStarted
  try {
  // Three tiers propose partitions; canonical page bounds can skip engraving.
  // Paper and spacing costs are combined; continuous and paged modes agree.
  const gaps = supplied.minimumNoteGap !== undefined ? [supplied.minimumNoteGap]
    : supplied.lineBreakMinimumNoteGap !== undefined ? [supplied.lineBreakMinimumNoteGap] : nativeStyle.noteGapCandidates
  const canonicalTrials = new ScoreBreakPlanCache<NativeGapTrial>()
  const trials = gaps.map(minimumNoteGap => {
    const lineDensityTarget = supplied.lineDensityTarget ?? (supplied.minimumNoteGap === undefined
      ? scoreTierDensityTarget(minimumNoteGap, nativeStyle.noteGapCandidates) : undefined)
    return {minimumNoteGap, trial: prepareNativeScoreAtGap(document,
      {...supplied, paged: true, coreGap: undefined, minimumNoteGap, lineDensityTarget}, timings, preparation, measurement,
      supplied.minimumNoteGap === undefined ? 'plan' : undefined, canonicalTrials)}
  })
  // Plans are prepared for every tier before any row is engraved. Cache only
  // this width's equivalent rows; pagination still runs independently.
  const equivalentRows: NativePageTrialCache = { blocks: new Map(), equivalentRows: new ScoreRowGeometryCache(), unifiedSpacing: supplied.minimumNoteGap === undefined }
  const partitions = new ScoreBreakPlanCache<NativeLayout>()
  return {
    rowCount: Math.min(...trials.map(({trial}) => trial.systemCount)),
    horizontalLowerBound: Math.min(...trials.map(({trial}) => trial.tierTotalCost)),
    lowerBound: () => Math.min(...trials.map(({trial}) => trial.tierTotalCost + scorePageCost(trial.fixedPageFloor()))),
    dispose: () => releaseNativeLyricHeights(supplied.textMeasurer ?? preparation.runtimeMeasurer?.value),
    complete: (): NativeLayout => {
  if (supplied.pageConstrainedBreaks !== true && !supplied.numericLayout && minimumQuality !== undefined && trials.every(({ trial }) => trial.score < minimumQuality))
    throw Object.assign(new Error('Width cannot improve the horizontal total cost'), { code: 'M3N_WIDTH_QUALITY_PRUNED' })
  if(supplied.numericLayout && maximumPageCount!==undefined) {
    const fontCannotWin=minimumQuality!==undefined && 1/(1+scoreNumberedFontCost(supplied.width))<minimumQuality
    if(trials.every(({trial})=>trial.pageFloor>maximumPageCount || fontCannotWin && trial.pageFloor>=maximumPageCount))
      throw Object.assign(new Error('Page and font lower bounds cannot improve the winner'),{code:'M3N_WIDTH_QUALITY_PRUNED'})
    const ceiling=maximumPageCount-(fontCannotWin ? 1 : 0)
    const since=timings ? performance.now() : 0
    // Compiled surrogate rows are cheap enough to measure directly. Do not
    // spend more on a static feasibility proof than on the candidate itself.
    const estimated = measurement && (scoreWidthPolicyState()).__m3nExperimentalRowReuse
    const impossible=!estimated && trials.every(({trial})=>trial.canFitPageCeiling?.(ceiling)===false)
    if(timings)timings.pageFeasibilityMs=(timings.pageFeasibilityMs ?? 0)+performance.now()-since
    if(impossible) {
      if(timings)timings.pageFeasibilityPrunes=(timings.pageFeasibilityPrunes ?? 0)+1
      throw Object.assign(new Error('Optimistic row graph cannot reach the incumbent page ceiling'),{code:'M3N_WIDTH_QUALITY_PRUNED'})
    }
  }
  const widthBound = scoreWidthPolicyState().widthBound
  let selected: NativeLayout | undefined, selectedCost = Infinity, selectedTotalCost = Infinity, selectedSpacing = 0
  const completed: ({ candidate: NativeLayout; quality: ReturnType<typeof nativeLayoutQuality> } | undefined)[] = []
  let oversized: { index: number; error: Error; minimumNoteGap: number; partition: NativeGapTrial['partition'] } | undefined
  const trialOrder = orderScoreSpacingTrials(trials, item => item.trial.tierCost)
  const reorderedTrials = trialOrder.some((trial, index) => trial.index !== index) ? trials.length : 1
  for (const { trial: { minimumNoteGap, trial }, index } of trialOrder) {
    const localCeiling = scoreSpacingTrialPageCeiling(trial.tierCost, minimumNoteGap, selected
      ? { pages: selected.pages.length, cost: selectedCost, spacing: selectedSpacing } : undefined, trial.systemCount + 1, reorderedTrials)
    const globalCeiling = scoreWidthCandidatePageCeiling(supplied.width, trial.tierTotalCost, trial.systemCount + 1, widthBound)
    const limit = Math.min(localCeiling ?? Infinity, globalCeiling ?? Infinity)
    const ceiling = Number.isFinite(limit) ? limit : undefined
    if (ceiling === 0) continue
    if (ceiling !== undefined && measurement && !(scoreWidthPolicyState()).__m3nExperimentalRowReuse) {
      const started = timings ? performance.now() : 0
      let impossible = false
      const maximumCost = Math.min(widthBound ? 1 / widthBound.quality - 1 : Infinity,
        selected ? selectedCost + scorePageCost(selected.pages.length) + scoreNumberedFontCost(supplied.width) : Infinity)
      const costMargin = 256 * Number.EPSILON * reorderedTrials * Math.max(1, Math.abs(maximumCost))
      try { impossible = trial.fixedPageFloor(ceiling, Number.isFinite(maximumCost) ? maximumCost + costMargin : undefined) > ceiling }
      catch { /* An unavailable proof must fall back to exact completion. */ }
      if (timings) timings.fixedPlanPageBoundMs = (timings.fixedPlanPageBoundMs ?? 0) + performance.now() - started
      if (impossible) {
        if (timings) timings.fixedPlanPageBoundPrunes = (timings.fixedPlanPageBoundPrunes ?? 0) + 1
        continue
      }
    }
    let candidate: NativeLayout
    try {
      const key = trial.partition.map(row => nativeRowIdentity(row))
      const saved = partitions.get(key)
      candidate = saved ?? trial.complete(scoreWidthPolicyState().__m3nExperimentalRowReuse ? {blocks: new Map()} : equivalentRows, ceiling)
      if (!saved) {
        partitions.set(key, candidate)
        if (timings) timings.completedLayoutTrials = (timings.completedLayoutTrials ?? 0) + 1
      }
      else if (timings) timings.equivalentPlanHits = (timings.equivalentPlanHits ?? 0) + 1
    }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'M3N_PAGE_BOUND_REJECTED') {
        if (timings) timings.pageCountTierPrunes = (timings.pageCountTierPrunes ?? 0) + 1
        continue
      }
      if (error instanceof Error && error.message.includes('单个谱行')) {
        if (!oversized || index < oversized.index) oversized = { index, error, minimumNoteGap, partition: trial.partition }
        continue
      }
      throw error
    }
    // Stretch magnitude shapes each tier's DP partition, but final ranking
    // combines paper use with common physical spacing cost.
    const candidateQuality = nativeLayoutQuality(candidate)
    completed[index] = { candidate, quality: candidateQuality }
    const candidateCost = candidateQuality.spacingCost + candidateQuality.overflowCost + candidateQuality.verticalCost
    if (!selected || compareScoreSpacingTrials(
      { pages: candidate.pages.length, cost: candidateCost, spacing: minimumNoteGap },
      { pages: selected.pages.length, cost: selectedCost, spacing: selectedSpacing }) < 0) {
      selected = candidate; selectedCost = candidateCost; selectedTotalCost = candidateQuality.totalCost; selectedSpacing = minimumNoteGap
    }

  }
  // Replay the original tier order, including its roundoff tie semantics.
  selected = undefined
  for (const [index, result] of completed.entries()) {
    if (!result) continue
    const { candidate, quality } = result, spacing = trials[index]!.minimumNoteGap
    const cost = quality.spacingCost + quality.overflowCost + quality.verticalCost
    if (!selected || compareScoreSpacingTrials({ pages: candidate.pages.length, cost, spacing },
      { pages: selected.pages.length, cost: selectedCost, spacing: selectedSpacing }) < 0) {
      selected = candidate; selectedCost = cost; selectedTotalCost = quality.totalCost; selectedSpacing = spacing
    }
  }
  if (widthBound && (!selected || !scoreWidthCandidateCanWin(supplied.width, selectedTotalCost, selected.pages.length, widthBound)))
    throw Object.assign(new Error('Exact total-cost bound cannot improve the incumbent'), { code: 'M3N_WIDTH_QUALITY_PRUNED' })
  if (!selected) {
    if (!supplied.paged && oversized) {
      const canonical = supplied.minimumNoteGap === undefined
      const fallback = layoutNativeScoreAtGap(document, { ...supplied,
        minimumNoteGap: canonical ? nativeStyle.noteGapCandidates[0]! : oversized.minimumNoteGap }, timings, preparation,
        canonical ? oversized.partition : undefined)
      fallback.breakSpacing = oversized.minimumNoteGap
      return fallback
    }
    throw oversized?.error ?? new Error('简谱间距候选为空。')
  }
  const repaginationStarted = timings ? performance.now() : 0
  selected.breakSpacing = selectedSpacing
  if (!measurement) repaginateNativeLayout(selected, supplied.paged, supplied.coreGap)
  if (timings) timings.repaginationMs = (timings.repaginationMs ?? 0) + performance.now() - repaginationStarted
  return selected
    },
  }
  } catch (error) {
    releaseNativeLyricHeights(supplied.textMeasurer ?? preparation.runtimeMeasurer?.value)
    throw error
  }
}

export function prepareNativeMeasurement(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>) {
  const prepared = prepareNativeLayoutSelection(document, supplied, timings, undefined, undefined, true)
  return {
    lowerBound: prepared.lowerBound,
    horizontalLowerBound: prepared.horizontalLowerBound,
    rowCount: prepared.rowCount,
    dispose: prepared.dispose,
    complete: () => {
      const layout = prepared.complete()
      return { quality: nativeLayoutQuality(layout), pageCount: layout.pages.length, systemCount: layout.systems.length,
        width: layout.options.width, margin: layout.margin, pagination: layout.pagination }
    },
  }
}

function layoutNativeScoreAtGap(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>, preparation?: NativeLayoutPreparation,
  partition?: NativeGapTrial['partition']): NativeLayout {
  const layout=prepareNativeScoreAtGap(document, supplied, timings, preparation, false, partition).complete()
  if(supplied.numericLayout)repaginateNativeLayout(layout,supplied.paged,supplied.coreGap)
  return layout
}
function prepareNativeScoreAtGap(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>, preparation?: NativeLayoutPreparation, measurement = false,
  fixedPartition?: 'plan' | readonly (readonly NativeMeasure[])[], canonicalTrials?: ScoreBreakPlanCache<NativeGapTrial>): NativeGapTrial {
  let stageStarted = timings ? performance.now() : 0
  const record = (name: string) => {
    if (!timings) return
    const now = performance.now()
    timings[name] = (timings[name] ?? 0) + now - stageStarted
    stageStarted = now
  }
  const recordPart = (name: string, since: number) => {
    if (timings) timings[name] = (timings[name] ?? 0) + performance.now() - since
  }
  if (timings) {
    const counter = fixedPartition === 'plan' ? 'lineBreakTrials' : 'layoutTrials'
    timings[counter] = (timings[counter] ?? 0) + 1
  }
  validate(supplied)
  const headerDocument = document
  const expanded = preparation?.projection ? preparation.expanded
    : supplied.fixedDo && (document.orderKeys?.some(Boolean) || hasPassKeys(document)) ? keyedDisplayPerformance(document) : undefined
  if (expanded) document = expanded.document
  const minimumNoteGap = supplied.minimumNoteGap ?? nativeStyle.minimumNoteGap
  const minimumNoteGapFloor = supplied.minimumNoteGapFloor ?? 0
  if (!Number.isFinite(minimumNoteGapFloor) || minimumNoteGapFloor < 0 || minimumNoteGapFloor > minimumNoteGap) throw new Error('最小间距下限必须非负且不大于最小基础间距。')
  const options = { ...supplied, width: Math.max(nativeStyle.minimumWidth, Math.round(supplied.width)), minimumNoteGap, minimumNoteGapFloor, equalMeasures: supplied.equalMeasures ?? document.equalMeasures }
  const horizontalKey = `${minimumNoteGap}:${minimumNoteGapFloor}:${options.equalMeasures ?? false}`
  const measuredProjection = preparation?.measuredProjections?.get(horizontalKey)
  let measurer = options.textMeasurer
  if(!measurer && preparation?.runtimeMeasurer?.timings===timings)measurer=preparation?.runtimeMeasurer?.value
  if (!measurer && !options.systemCjk) measurer = fontDesignMeasurer(options.textMeasurementCache, timings)
  if (!measurer && typeof window !== 'undefined' && typeof CanvasRenderingContext2D !== 'undefined') {
    const context = preparation?.canvas ?? window.document.createElement('canvas').getContext('2d')
    if(context && preparation)preparation.canvas=context
    if (context) measurer = new CanvasTextMeasurer(context, timings, options.textMeasurementCache, true, options.systemCjk)
  }
  measurer ??= new DefaultTextMeasurer()
  const margin = Math.max(options.pageMargin ?? nativeStyle.defaultPageMargin, measurer.designMetrics ? nativeStyle.designInkEdgeGuard : 0)
  if (margin * 2 + nativeStyle.minimumContentWidth > options.width) throw new Error('简谱页边距过大。')
  if(preparation && !options.textMeasurer)preparation.runtimeMeasurer={timings,value:measurer}
  if(preparation){preparation.lyricHeights ??= new WeakMap();cacheNativeLyricHeights(measurer,preparation.lyricHeights)}
  const projectionStarted = timings ? performance.now() : 0
  let projection: NativeProjection
  let borrowedGlyphs = Boolean(measuredProjection && options.numericLayout)
  if (preparation?.projection) {
    const source=measuredProjection ?? preparation.projection
    projection = borrowedGlyphs ? source : cloneNativeProjection(source)
    // Structural parenthesis clearance is fixed, independently of proposal tier.
    let enclosure: { left: number; right: number } | undefined
    if (!measuredProjection) for (const glyph of projection.glyphs) {
      if (!glyph.instrumental) continue
      if (!enclosure) {
        const style = { fontSize: nativeStyle.music, fontFamily: SCORE_NUMBER_FONT }
        const left = measurer.measureText('(', style), right = measurer.measureText(')', style)
        enclosure = { left: left.w - Math.min(0, left.inkLeft ?? 0), right: Math.max(right.w, right.inkRight ?? right.w) }
      }
      glyph.parenthesisGap = scoreBarlineGap()
      glyph.parenthesisLeft = enclosure.left + glyph.parenthesisGap
      glyph.parenthesisRight = enclosure.right + glyph.parenthesisGap
    }
    if (timings) timings.projectionReuses = (timings.projectionReuses ?? 0) + 1
  } else {
    const measured = projectNativeScore(document, { ...options, textMeasurer: measurer, displayLyrics: expanded?.lyrics, expandedDisplay: Boolean(expanded) })
    if (timings) timings.projectionBuilds = (timings.projectionBuilds ?? 0) + 1
    if (preparation) { preparation.projection = measured; preparation.expanded = expanded; projection = cloneNativeProjection(measured) }
    else projection = measured
  }
  recordPart('scoreProjectionMs', projectionStarted)
  // Relation identities, nesting and arc chains depend on musical inputs, not
  // the spacing trial. Only remap endpoints to this trial's private glyphs.
  const relationPreparationStarted = timings ? performance.now() : 0
  let relations: NativeRelation[]
  if (preparation?.relations) {
    relations = preparation.relations.map(relation => ({ ...relation, first: projection.glyphs[relation.first]!, last: projection.glyphs[relation.last]! }))
    if (!measuredProjection) reserveInstrumentalEndpoints(relations, projection)
    if (timings) timings.relationPlanReuses = (timings.relationPlanReuses ?? 0) + 1
  } else {
    relations = relationsFor(document, projection)
    if (preparation) {
      const indices = new Map(projection.glyphs.map((glyph, index) => [glyph, index]))
      preparation.relations = relations.map(relation => ({ ...relation, first: indices.get(relation.first)!, last: indices.get(relation.last)! }))
    }
    if (timings) timings.relationPlanBuilds = (timings.relationPlanBuilds ?? 0) + 1
  }
  recordPart('relationPreparationMs', relationPreparationStarted)
  const available = options.width - 2 * margin
  const headerStarted = timings ? performance.now() : 0
  if (preparation) preparation.commonHeader ??= new Map()
  // A deferred candidate owns this width's header cache even after the task
  // prepares another width. Dynamic gap fits must not consult its new cache.
  const headerPreparation = preparation?.header
  const headerKey=`geometry:${minimumNoteGap}:${scoreVerticalSpacing().minimum}`
  let header=headerPreparation?.get(headerKey) as ReturnType<typeof nativeHeaderGeometry>|undefined
  if(!header){header=nativeHeaderGeometry(headerDocument, options.width, margin, measurer, nativeHeaderGap(), options, headerPreparation, preparation?.commonHeader);headerPreparation?.set(headerKey,header)}
  recordPart('headerGeometryMs', headerStarted)
  const headerHeight = header.height
  const headerAtGap = (gap: number) => nativeHeaderGeometry(headerDocument, options.width, margin, measurer,
    nativeHeaderGap(gap), options, headerPreparation, preparation?.commonHeader)
  let resolvedHeaderGap: number | undefined
  let resolvedHeader: ReturnType<typeof nativeHeaderGeometry>
  const resolvedHeaderAt = (gap: number) => {
    if (resolvedHeaderGap !== gap) { resolvedHeader = headerAtGap(gap); resolvedHeaderGap = gap }
    return resolvedHeader
  }
  record('projectionMs')
  // These minima depend on immutable music, gap and equal-measure settings,
  // never on page width. Keep an unplaced measured projection for each gap;
  // row splitting and final placement still belong to this candidate alone.
  let templates:NativeHorizontalTemplates|undefined
  if(preparation) {
    preparation.horizontalTemplates ??= new Map()
    templates=preparation.horizontalTemplates.get(horizontalKey)
    if(!templates)preparation.horizontalTemplates.set(horizontalKey,templates=new Map())
  }
  cacheNativeHorizontal(options,templates)
  if (measuredProjection) {
    if (timings) timings.horizontalMeasureReuses = (timings.horizontalMeasureReuses ?? 0) + 1
  } else {
    measureNativeHorizontal(projection.measures, options)
    if (preparation) {
      preparation.measuredProjections ??= new Map()
      // Snapshot before any row is split or placed. Subsequent candidates copy
      // these measured minima with their private placement state in one pass.
      preparation.measuredProjections.set(horizontalKey, cloneNativeProjection(projection))
    }
  }
  record('horizontalMeasureMs')
  // A closing cross-row arc needs a full horizontal turn before its first
  // note. Reserve that space while choosing rows, rather than flattening it.
  const incomingArcs=new Map<NativeGlyph,NativeRelation[]>()
  for(const relation of relations)if(relation.kind==='tie' || relation.kind==='slur') {
    const incoming=incomingArcs.get(relation.last)
    if(incoming)incoming.push(relation);else incomingArcs.set(relation.last,[relation])
  }
  const arcLeadingCache=preparation ? preparation.arcLeading ??= new Map<string,number>() : undefined
  const arcLeading = (measures: NativeMeasure[]) => {
    const key=arcLeadingCache && measures.length && measures.every(measure=>!measure.continuation && measure.lastFragment)
      ? `${horizontalKey}:${measures[0]!.id}:${measures.at(-1)!.id}` : undefined
    const saved=key===undefined ? undefined : arcLeadingCache!.get(key)
    if(saved!==undefined)return saved
    const firstByLane = new Map<string, NativeGlyph>()
    for(const measure of measures)for(const column of measure.columns)for(const glyph of column.glyphs)
      if(!firstByLane.has(glyph.lane))firstByLane.set(glyph.lane,glyph)
    let leading=0
    for(const glyph of firstByLane.values())for(const relation of incomingArcs.get(glyph) ?? []) {
      if(!measures.some(measure=>measure.columns.some(column=>column.glyphs.includes(relation.first))))
        leading=Math.max(leading,nativeStyle.music*.45*1.2-(glyph.musicLeft ?? glyph.left))
    }
    if(key!==undefined)arcLeadingCache!.set(key,leading)
    return leading
  }
  if (preparation) preparation.rowMinimums ??= new Map()
  let rowMinimums = preparation?.rowMinimums?.get(horizontalKey)
  if (preparation && !rowMinimums) preparation.rowMinimums!.set(horizontalKey, rowMinimums = new Map())
  let graphCache: Map<string,ScoreLineCandidate[][]> | undefined
  if(preparation) {
    preparation.lineGraphs ??= new Map()
    graphCache=preparation.lineGraphs.get(horizontalKey)
    if(!graphCache)preparation.lineGraphs.set(horizontalKey,graphCache=new Map())
  }
  const fixedRows = typeof fixedPartition === 'object' ? fixedPartition : undefined
  const linePlan: ReturnType<typeof breakMeasures> = fixedRows ? (() => {
    const originals = new Map(projection.measures.map(measure => [measure.id, measure]))
    let end = 0
    const ends: number[] = [], candidates: ScoreLineCandidate[][] = []
    const lines = fixedRows.map(row => {
      const measures = row.map(fragment => {
        const measure = originals.get(fragment.id)!
        if (!fragment.continuation && fragment.lastFragment) return measure
        const ids = new Set(fragment.columns.flatMap(column => column.glyphs.map(glyph => glyph.id)))
        const columns = measure.columns.filter(column => column.glyphs.some(glyph => ids.has(glyph.id)))
        const first = columns[0]!, last = columns.at(-1)!
        return { ...measure, columns, continuation: fragment.continuation, lastFragment: fragment.lastFragment,
          breakBefore: fragment.breakBefore, breakAfter: fragment.breakAfter, coreGapBefore: fragment.coreGapBefore,
          naturalStart: first.naturalStart, naturalEnd: last.naturalEnd,
          minimumStart: first.minimumStart!, minimumEnd: last.minimumEnd!, minimum: last.minimumEnd! - first.minimumStart! }
      })
      const start = end; end += measures.length; ends.push(end)
      const density = nativeHorizontalSpacing(measures, options).minimumWidth / Math.max(1, available - arcLeading(measures))
      candidates[start] = [{ end, density }]
      return { measures, density }
    })
    for (let i = 0; i < end; i++) candidates[i] ??= []
    return { lines, ends, candidates }
  })() : breakMeasures(projection.measures, available, options, arcLeading, timings, rowMinimums, undefined, graphCache)
  const { lines } = linePlan
  record('lineBreakMs')
  if (fixedPartition === 'plan') {
    let canonical: NativeGapTrial | undefined
    const partition = lines.map(line => line.measures)
    const key = partition.map(row => nativeRowIdentity(row))
    const resolve = () => {
      if (!canonical) {
        canonical = canonicalTrials?.get(key)
        if (!canonical) {
          canonical = prepareNativeScoreAtGap(document,
            { ...supplied, minimumNoteGap: nativeStyle.noteGapCandidates[0]!, lineDensityTarget: undefined }, timings, preparation, measurement, partition)
          canonicalTrials?.set(key, canonical)
        }
      }
      return canonical
    }
    return { partition, get pageFloor() { return resolve().pageFloor }, fixedPageFloor: (ceiling, cost) => resolve().fixedPageFloor(ceiling, cost),
      get score() { return resolve().score }, get tierTotalCost() { return resolve().tierTotalCost }, get tierCost() { return resolve().tierCost },
      systemCount: lines.length, complete: (cache, ceiling) => resolve().complete(cache, ceiling),
      canFitPageCeiling: ceiling => resolve().canFitPageCeiling?.(ceiling) ?? true }
  }
  const rhythmicGapFor=(measures:NativeMeasure[])=>{
    const width=available-arcLeading(measures)
    const key=measures.every(m=>!m.continuation && m.lastFragment) ? `${horizontalKey}:${width}:${measures.map(m=>m.id).join(':')}` : undefined
    if(preparation && key!==undefined) {
      preparation.unitGaps ??= new Map()
      if(preparation.unitGaps.has(key))return preparation.unitGaps.get(key)
      const gap=nativeRhythmicSpacing(measures,options,width);preparation.unitGaps.set(key,gap);return gap
    }
    return nativeRhythmicSpacing(measures,options,width)
  }
  const systems: NativeSystem[] = lines.map(({ measures, density }, index) => {
    const spacing = rhythmicGapFor(measures)
    return { horizontalDensity: density, unitRhythmicGap: spacing?.gap, rhythmicGaps: spacing?.gaps,
      index, numericGeometry: options.numericLayout, measures, lanes: [],
      top: 0, bottom: 0, page: 0, volta: measures.some(measure => measure.source.ending), relations: [] }
  })
  record('horizontalQualityMs')
  // Named sections are labels within a projected part; expanded performances
  // can also introduce part boundaries. Neither a phrase nor {br} ends a section.
  const startsSection = (current: NativeSystem, previous: NativeSystem) => {
    return startsNativeSection(current.measures[0]!, previous.measures.at(-1))
  }
  // Reference each section's terminal row to all preceding rows in that section,
  // rather than to a possibly unusually tight immediate predecessor. This is
  // horizontal metadata already computed for ranking, so no engraving is repeated.
  const endingGapReferences = new Map<NativeSystem, number>()
  let sectionGapSum = 0, sectionGapCount = 0
  for (const system of systems) {
    const previous = systems[system.index - 1], next = systems[system.index + 1]
    if (previous && startsSection(system, previous)) { sectionGapSum = 0; sectionGapCount = 0 }
    if (!next || startsSection(next, system)) {
      if (sectionGapCount) endingGapReferences.set(system, sectionGapSum / sectionGapCount)
    } else if (system.unitRhythmicGap !== undefined) {
      sectionGapSum += system.unitRhythmicGap; sectionGapCount++
    }
  }
  const systemOf = new Map<NativeGlyph, number>()
  let proxyPlacementRows: Set<number> | undefined
  const proxyPlacements = new Map<NativeSystem,{key:string;block:ScorePageBlock}>()
  const spacingFor=(measures:NativeMeasure[])=>{
    const key=measures.every(m=>!m.continuation && m.lastFragment) ? `${horizontalKey}:${measures.map(m=>m.id).join(':')}` : undefined
    if(preparation && key!==undefined) {
      preparation.spacings ??= new Map()
      let spacing=preparation.spacings.get(key)
      if(!spacing){spacing=nativeHorizontalSpacing(measures,options);preparation.spacings.set(key,spacing)}
      return spacing
    }
    return nativeHorizontalSpacing(measures,options)
  }
  const placementFrame = (system: NativeSystem) => {
    const leading = arcLeading(system.measures)
    const x = margin + leading
    if (leading > 0) system.arcContinuationLeft = margin
    let width = options.width - margin - x
    const previous = systems[system.index - 1], next = systems[system.index + 1]
    if (previous && !startsSection(system, previous) && (!next || startsSection(next, system))) {
      width = nativeLastLineWidth(spacingFor(system.measures), width,
        spacingFor(previous.measures), available - arcLeading(previous.measures),
        system.unitRhythmicGap !== undefined && endingGapReferences.has(system)
          ? { current: system.unitRhythmicGap, reference: endingGapReferences.get(system)! } : undefined)
    }
    return {x,width}
  }
  const placeSystem = (system: NativeSystem,cache?:NativePageTrialCache) => {
    const {x,width} = placementFrame(system)
    if (proxyPlacementRows?.has(system.index)) {
      const key = scoreWidthProxyKey(minimumNoteGap, minimumNoteGapFloor, options.equalMeasures ?? false, nativeRowIdentity(system.measures),system.arcContinuationLeft)
      const saved = preparation?.proxyRows?.get(key)
      if (saved) {
        const warp = <T extends NativeInk>(pieces: readonly T[]) => proxyScoreWidthInk(pieces,saved.left,saved.right,x,x+width)
        const block = {...saved.block,ink:warp(saved.block.ink ?? []),boundaryInk:warp(saved.block.boundaryInk ?? []),edgeInk:warp(saved.block.edgeInk ?? [])}
        system.measures[0]!.start=x; system.measures.at(-1)!.end=x+width
        proxyPlacements.set(system,{key:`proxy:${key}:${x}:${width}`,block})
        return
      }
    }
    // Canonical constraints make row identity and its actual frame sufficient
    // for horizontal reuse; explicit tier overrides retain separate solving.
    const placedKey=cache && (!cache.equivalentRows || cache.unifiedSpacing) ? `${nativeRowIdentity(system.measures)}:${x}:${width}` : undefined
    if(cache && placedKey!==undefined) {
      const saved=cache.horizontal?.get(placedKey)
      if(saved){restoreNativeRowHorizontal(system,saved);return}
    }
    const glyphs = placeNativeHorizontal(system.measures, options, x, width)
    for (const glyph of glyphs) systemOf.set(glyph, system.index)
    const laneNames = [...new Set(glyphs.map(glyph => glyph.lane))].sort((a, b) => a === 'melody' ? -1 : b === 'melody' ? 1 : a === 'bass' ? 1 : b === 'bass' ? -1 : a.localeCompare(b))
    for (const lane of laneNames) {
      const members = glyphs.filter(glyph => glyph.lane === lane)
      const rows = [...new Set(members.flatMap(glyph => [...glyph.lyrics].filter(([, row]) => row.annotation || row.texts.some(text => text.replaceAll('\u200B', '').trim())).map(([row]) => row)))].sort((a, b) => a - b)
      const bars = system.measures.flatMap((_, index) => nativeLaneBarPositions(system.measures, index, lane))
        .map(bar => nativeBarInk(bar.kind, bar.x, 0, measurer))
      const bodyBottom = Math.max(0, ...bars.map(ink => ink.bottom), ...members.map(glyph => glyph.bottom))
      const lyricBottom = Math.max(...members.map(glyph => glyph.musicBottom ?? glyph.bottom))
      system.lanes.push({ id: lane, y: 0, top: Math.max(0, ...bars.map(ink => -ink.top), ...members.map(glyph => glyph.top)), bodyBottom, lyricBottom, bottom: bodyBottom, rows })
    }
    if(cache && placedKey!==undefined){cache.horizontal ??= new Map();cache.horizontal.set(placedKey,captureNativeRowHorizontal(system))}
  }
  const horizontal = { options, margin, systems, pages: [] }
  const quality = nativeLayoutQuality(horizontal)
  const plannedFragments = linePlan.lines.flatMap(line => line.measures)
  let pageFloor:number|undefined
  const minimumPages=()=>{
    if(pageFloor!==undefined)return pageFloor
    if(!linePlan.candidates.length)return pageFloor=1
    const extents=plannedFragments.map(measure=>{
      let top=-Infinity,bottom=Infinity
      for(const column of measure.columns)for(const glyph of column.glyphs) {
        const box=glyph.coreInk ? nativeCoreInkBox(glyph.coreInk) : undefined
        top=Math.max(top,Math.min(0,box?.top ?? 0))
        bottom=Math.min(bottom,Math.max(0,box?.bottom ?? 0))
      }
      return {top:Number.isFinite(top) ? top : 0,bottom:Number.isFinite(bottom) ? bottom : 0}
    })
    const gap=options.coreGap ?? scoreVerticalSpacing().minimum
    const suffix=Array<number>(plannedFragments.length+1).fill(Infinity);suffix[plannedFragments.length]=0
    for(let start=plannedFragments.length-1;start>=0;start--) {
      let top=-Infinity,bottom=Infinity,previous=start
      for(const row of linePlan.candidates[start]!) {
        for(let at=previous;at<row.end;at++){top=Math.max(top,extents[at]!.top);bottom=Math.min(bottom,extents[at]!.bottom)}
        previous=row.end
        suffix[start]=Math.min(suffix[start]!,Math.max(0,bottom-top)+gap+suffix[row.end]!)
      }
    }
    // Each page can omit at most one inter-row clearance. Header space and
    // every non-core primitive are omitted, so this is a lower bound for all
    // legal partitions, independent of either tier's chosen horizontal plan.
    return pageFloor=Math.max(1,Math.ceil((suffix[0]!-1e-6)/(Math.floor(options.width*A4_CONTENT_ASPECT_RATIO)-2*margin+gap)))
  }
  const fixedCoreLowerBound=(start:number,end:number)=>{
    const measures=plannedFragments.slice(start,end)
    // Bound the weighted static core over every possible ending width,
    // rather than retaining only the shallowest individual note. Search
    // widths share the same interval; wider public API calls get a new key.
    const maximumWidth=Math.max(scoreLayoutConfig.pageWidth.unit*scoreLayoutConfig.pageWidth.maximumMultiple,options.width)-2*margin-arcLeading(measures)
    const key=measures.every(measure=>!measure.continuation && measure.lastFragment) ? `${horizontalKey}:${maximumWidth}:${nativeRowIdentity(measures)}` : undefined
    if(preparation)preparation.fixedCoreBounds ??= new Map()
    let block=key===undefined ? undefined : preparation?.fixedCoreBounds?.get(key)
    if(!block) {
      block=nativeRowCoreLowerBound(measures,measurer,{...options,width:maximumWidth},templates)
      if(key!==undefined)preparation?.fixedCoreBounds?.set(key,block)
    }
    return block
  }
  // Equivalent spacing tiers resolve to this same immutable fixed plan.
  // An early-stopped proof belongs only to its original page ceiling.
  const fixedPageFloors = new Map<number | undefined, { pages: number; canWin: (cost: number) => boolean }>()
  const finishLayout = (blocks:ScorePageBlock[], measuredSystems:NativeSystem[], pageCeiling?:number,
    sources?: readonly (ScorePageBlock | (() => ScorePageBlock))[]):NativeLayout => {
    const resultSystems = measurement ? measuredSystems.map(system => ({ ...system,
      measures: system.measures.map(measure => ({ ...measure })) })) : measuredSystems
    const layout: NativeLayout = { document, headerDocument, projection, systems:resultSystems, pages: [], relations, options, measurer, headerHeight, margin,
      pagination: prepareScorePagination(sources ?? blocks, { immutableBlocks: true }), verticalBlocks: blocks, headerAtGap, headerBlocks: header.blocks }
    const vertical = options.coreGap === undefined ? scoreVerticalSpacing() : scoreFixedVerticalSpacing(options.coreGap)
    const gap = options.coreGap ?? vertical!.minimum
    const pageFitStarted = timings ? performance.now() : 0
    const pagination = layout.pagination({ pageHeight: options.paged ? Math.floor(options.width * A4_CONTENT_ASPECT_RATIO) : Infinity,
      margin, gap, vertical, pageCeiling, headerGap: nativeHeaderGap(), headerGapRatio: 2 / 3, maxGap: options.coreGap ?? (options.paged ? vertical!.maximum : gap) })
    // Internal numeric trials need only page membership. The public entry point
    // fits the winner's vertical spacing and publishes coordinates exactly once.
    if(options.numericLayout) { layout.verticalCost = pagination.verticalCost ?? 0; layout.pages=pagination.heights.map((height,index)=>({index,width:options.width,height,systems:[],coreGap:pagination.coreGaps?.[index]})) }
    else positionNativeLayout(layout, pagination)
    if (timings) timings.pageFitMs = (timings.pageFitMs ?? 0) + performance.now() - pageFitStarted
    record('verticalPaginationMs')
    return layout
  }
  return { partition: lines.map(line => line.measures), get pageFloor(){return options.numericLayout ? minimumPages() : 1},
    fixedPageFloor: (pageCeiling?: number, maximumCost?: number) => {
      const cached = fixedPageFloors.get(pageCeiling)
      if (cached !== undefined) {
        if (timings) timings.fixedPlanPageBoundCacheHits = (timings.fixedPlanPageBoundCacheHits ?? 0) + 1
        return maximumCost === undefined || cached.canWin(maximumCost) ? cached.pages : Infinity
      }
      const remember = (pages: number) => {
        const canWin = (maximumCost: number) => {
          if (pageCeiling !== undefined && pages > pageCeiling) return false
          const possible = scoreCorePageCostCanWin(sources, {...context, directional,
            minimumPages: pages, maximumPages: pageCeiling ?? systems.length + 1, musicRows: systems.length,
            horizontalCost: quality.totalCost, maximumCost})
          if (!possible && timings) timings.fixedPlanCostBoundPrunes = (timings.fixedPlanCostBoundPrunes ?? 0) + 1
          return possible
        }
        fixedPageFloors.set(pageCeiling, {pages, canWin})
        return maximumCost === undefined || canWin(maximumCost) ? pages : Infinity
      }
      // Strong one-sided proofs are optional. Sparse descriptions rarely
      // strengthen enough row adjacencies to repay their preparation cost.
      let descriptions = 0
      if (systems.length >= 8) for (const glyph of projection.glyphs) if (glyph.annotations.length && ++descriptions >= 8) break
      const descriptionsProof = descriptions >= 8
      const directional = descriptionsProof || projection.glyphs.some(glyph => glyph.lyrics.size > 0)
      const tupletsByFirst = descriptionsProof ? new Map<string, NativeRelation[]>() : undefined
      if (tupletsByFirst) for (const relation of relations) if (relation.kind === 'tuplet') {
        const peers = tupletsByFirst.get(relation.first.id)
        if (peers) peers.push(relation); else tupletsByFirst.set(relation.first.id, [relation])
      }
      let start = 0
      const blocks = linePlan.ends.map((end, index) => {
        const first = start; start = end
        let saved: ScorePageBlock | undefined
        return () => {
          if (saved) return saved
          const members = plannedFragments.slice(first, end)
          const { x, width } = placementFrame(systems[index]!)
          const key = preparation && members.every(measure => !measure.continuation && measure.lastFragment)
            ? `${horizontalKey}:${options.width}:${margin}:${x}:${width}:${descriptionsProof}:${nativeRowIdentity(members)}` : undefined
          if (key !== undefined) {
            preparation!.fixedRowBounds ??= new Map()
            const cached = preparation!.fixedRowBounds.get(key)
            if (cached) {
              if (timings) timings.fixedRowBoundCacheHits = (timings.fixedRowBoundCacheHits ?? 0) + 1
              return saved = cached
            }
          }
          if (members.some(measure => measure.columns.some(column => column.glyphs.some(glyph => glyph.lyrics.size)))) {
            const floor = fixedCoreLowerBound(first, end)
            saved = nativeRowCoreLowerBound(members, measurer, { ...options, x, width }, templates, true, floor)
          } else saved = nativeRowCoreLowerBound(members, measurer, { ...options, x, width, tupletsByFirst, pageWidth: descriptionsProof ? options.width : undefined, margin }, templates, true)
          if (key !== undefined) preparation!.fixedRowBounds!.set(key, saved)
          return saved
        }
      })
      const sources = [...header.blocks, ...blocks]
      const context = {
        pageHeight: Math.floor(options.width * A4_CONTENT_ASPECT_RATIO), margin,
        gap: options.coreGap ?? scoreVerticalSpacing().minimum,
        vertical: options.coreGap === undefined ? scoreVerticalSpacing() : scoreFixedVerticalSpacing(options.coreGap), headerGap: nativeHeaderGap(), pageCeiling,
      }
      const coarse = scoreCorePageLowerBound(sources, context)
      if (!directional || pageCeiling !== undefined && coarse > pageCeiling) return remember(coarse)
      if (timings) timings.directionalPageBoundChecks = (timings.directionalPageBoundChecks ?? 0) + 1
      const strengthened = scoreCorePageLowerBound(sources, {...context, directional:true})
      if (timings && pageCeiling !== undefined && strengthened > pageCeiling)
        timings.directionalPageBoundPrunes = (timings.directionalPageBoundPrunes ?? 0) + 1
      return remember(strengthened)
    },
    canFitPageCeiling: options.numericLayout ? ceiling=>{
      const headers=header.blocks.map(block=>({height:block.height,ink:block.ink}))
      preparation ??= {header:new Map()}
      preparation.feasibilityWitnesses ??= new Map()
      let witnessCache=preparation.feasibilityWitnesses.get(horizontalKey)
      if(!witnessCache)preparation.feasibilityWitnesses.set(horizontalKey,witnessCache={})
      return scorePageFeasibility(linePlan.candidates,fixedCoreLowerBound,headers,{
        pageHeight:Math.floor(options.width*A4_CONTENT_ASPECT_RATIO),margin,
        gap:options.coreGap ?? scoreVerticalSpacing().minimum,vertical:options.coreGap === undefined ? scoreVerticalSpacing() : scoreFixedVerticalSpacing(options.coreGap),headerGap:nativeHeaderGap(),witnessCache,
      })(linePlan.candidates,ceiling)
    } : undefined,
    score: 1 / (1 + quality.totalCost), tierTotalCost: quality.totalCost, tierCost: quality.spacingCost + quality.overflowCost, systemCount: systems.length, complete: (rowCache, pageLimit) => {
  // Preparation and completion can be interleaved across spacing trials.
  // The deferred path must not charge another trial's work to this one.
  stageStarted = timings ? performance.now() : 0
  // A fully compiled surrogate plan needs no mutable glyph arena, relation
  // placement or snapshot restoration. Keep this path inside measurement;
  // the selected width is still verified with the experiment switched off.
  if (measurement && options.numericLayout && preparation?.proxyRows
    && (scoreWidthPolicyState()).__m3nExperimentalRowReuse) {
    const proxyTemplates = preparation.proxyRows
    const compiled = systems.map(system => {
      const frame = placementFrame(system)
      const key = scoreWidthProxyKey(minimumNoteGap, minimumNoteGapFloor, options.equalMeasures ?? false, nativeRowIdentity(system.measures),system.arcContinuationLeft)
      const saved = proxyTemplates.get(key)
      return saved ? {system,frame,key,saved} : undefined
    })
    if (compiled.every(row => row!==undefined)) {
      const headers = rowCache?.headers ?? header.blocks.map(block => ({height:block.height,ink:block.ink}))
      if (rowCache) rowCache.headers=headers
      const blocks = compiled.map(({system,frame,key,saved}) => {
        const warp = <T extends NativeInk>(pieces:readonly T[]) => proxyScoreWidthInk(pieces,saved.left,saved.right,frame.x,frame.x+frame.width)
        const block = {...saved.block,ink:warp(saved.block.ink ?? []),boundaryInk:warp(saved.block.boundaryInk ?? []),edgeInk:warp(saved.block.edgeInk ?? [])}
        system.measures=system.measures.map(measure=>({...measure}))
        system.measures[0]!.start=frame.x;system.measures.at(-1)!.end=frame.x+frame.width
        rowCache?.blocks.set(`proxy:${key}:${frame.x}:${frame.width}`,block)
        return block
      })
      if (timings) timings.compiledProxyPlans=(timings.compiledProxyPlans ?? 0)+1
      return finishLayout([...headers,...blocks],systems,pageLimit)
    }
  }
  if (borrowedGlyphs) {
    const started = timings ? performance.now() : 0
    let owned: NativeProjection
    if (measurement && preparation) {
      preparation.workspaces ??= new WeakMap()
      let workspace = preparation.workspaces.get(projection)
      if (!workspace) { workspace = new NativePlacementWorkspace(projection); preparation.workspaces.set(projection, workspace) }
      owned = workspace.reset()
      if (timings) timings.measurementWorkspaceResets = (timings.measurementWorkspaceResets ?? 0) + 1
    } else owned = cloneNativeProjection(projection)
    const measures = new Map(projection.measures.map((measure, index) => [measure, owned.measures[index]!]))
    let columns: Map<NativeColumn, NativeColumn> | undefined
    // Keep preparation's columns intact: horizontal templates can still use
    // them to bind controls lazily. Split descriptors retain their own spans.
    for (const fragment of plannedFragments) if (!measures.has(fragment)) {
      columns ??= new Map(projection.measures.flatMap((measure, index) => measure.columns.map((column, at) =>
        [column, owned.measures[index]!.columns[at]!] as const)))
      measures.set(fragment, { ...fragment, columns: fragment.columns.map(column => columns!.get(column)!) })
    }
    for (const system of systems) system.measures = system.measures.map(measure => measures.get(measure)!)
    for (let index = 0; index < plannedFragments.length; index++) plannedFragments[index] = measures.get(plannedFragments[index]!)!
    projection = owned
    incomingArcs.clear()
    for (const [index, relation] of relations.entries()) {
      const endpoints = preparation!.relations![index]!
      relation.first = owned.glyphs[endpoints.first]!; relation.last = owned.glyphs[endpoints.last]!
      if (relation.kind === 'tie' || relation.kind === 'slur') {
        const incoming = incomingArcs.get(relation.last)
        if (incoming) incoming.push(relation); else incomingArcs.set(relation.last, [relation])
      }
    }
    cacheNativeHorizontal(options, templates)
    borrowedGlyphs = false
    recordPart('deferredGlyphCopyMs', started)
  }
  stageStarted = timings ? performance.now() : 0
  for (const system of systems) for (const measure of system.measures) for (const column of measure.columns)
    for (const glyph of column.glyphs) systemOf.set(glyph, system.index)
  if (measurement && rowCache && preparation?.proxyRows && (scoreWidthPolicyState()).__m3nExperimentalRowReuse) {
    proxyPlacementRows = new Set(systems.map(system=>system.index))
    for (const relation of relations) {
      const first=systemOf.get(relation.first),last=systemOf.get(relation.last)
      if (first===undefined || last===undefined) continue
      if (first!==last || relation.kind==='cresc' || relation.kind==='decres') for(let index=first;index<=last;index++) proxyPlacementRows.delete(index)
    }
  }
  for (const system of systems) placeSystem(system,rowCache)
  record('horizontalPlacementMs')
  cacheNativeHairpins(systems)
  const dependencies=new Map<NativeSystem,number[][]>()
  if(rowCache)for(const relation of relations) {
    if(relation.kind==='cresc' || relation.kind==='decres')for(const segment of nativeHairpinSegments(relation,systems)) {
      const values=dependencies.get(segment.system) ?? []
      values.push([segment.left,segment.right,segment.startHalf,segment.endHalf,segment.stroke]);dependencies.set(segment.system,values)
    }
    else if(relation.kind==='tuplet' && systemOf.get(relation.first)!==systemOf.get(relation.last)) {
      for(let index=systemOf.get(relation.first)!;index<=systemOf.get(relation.last)!;index++) {
        const system=systems[index]!,values=dependencies.get(system) ?? []
        values.push([relation.first.x,relation.last.x]);dependencies.set(system,values)
      }
    }
  }
  const cacheSafe = rowCache
  const relationContexts = new Map<number, Array<[string, string, string]>>()
  if (rowCache?.equivalentRows) for (const relation of relations) {
    const first = systemOf.get(relation.first), last = systemOf.get(relation.last)
    if (first === undefined || last === undefined || first === last) continue
    const context: [string, string, string] = [relation.kind, nativeRowIdentity(systems[first]!.measures), nativeRowIdentity(systems[last]!.measures)]
    for (let index = first; index <= last; index++) {
      let contexts = relationContexts.get(index)
      if (!contexts) { contexts = []; relationContexts.set(index, contexts) }
      contexts.push(context)
    }
  }
  let endingPartition: string[] | undefined
  const rowKeys = cacheSafe ? systems.map(system => {
    const identity = nativeRowIdentity(system.measures)
    if (!rowCache.equivalentRows) return proxyPlacements.get(system)?.key ?? JSON.stringify([
      identity, system.arcContinuationLeft, dependencies.get(system),
      system.measures.map(measure => [measure.start, measure.end, measure.columns.map(column => column.x)]),
    ])
    const coordinates = [system.arcContinuationLeft ?? 0]
    for (const dependency of dependencies.get(system) ?? []) coordinates.push(...dependency)
    for (const measure of system.measures) {
      coordinates.push(measure.start, measure.end, measure.barX ?? Infinity, measure.openingBarX ?? Infinity)
      for (const column of measure.columns) {
        coordinates.push(column.x)
        for (const glyph of column.glyphs) {
          coordinates.push(glyph.x, glyph.left, glyph.right, glyph.top, glyph.bottom, glyph.parenthesisGap ?? 0)
          for (const control of glyph.controls) coordinates.push(control.x ?? Infinity)
        }
      }
    }
    // Retain cross-row relation order and the complete ending partition.
    if (system.volta) endingPartition ??= systems.map(row => nativeRowIdentity(row.measures))
    const context = JSON.stringify([identity, system.volta ? endingPartition : undefined, relationContexts.get(system.index) ?? []])
    const saved = rowCache.equivalentRows.get(context, coordinates)
    if (saved !== undefined) return saved
    const key = `exact-row:${rowCache.nextEquivalentRowId ?? 0}`
    rowCache.nextEquivalentRowId = (rowCache.nextEquivalentRowId ?? 0) + 1
    rowCache.equivalentRows.set(context, coordinates, key)
    return key
  }) : undefined
  const headerBlocks = rowCache?.headers ?? header.blocks.map((block,index) => ({ height: block.height, ink: block.ink,
    atRowGap: (gap: number) => { const resolved = resolvedHeaderAt(gap).blocks[index]!; return {height:resolved.height,ink:resolved.ink} } }))
  if (rowCache) rowCache.headers = headerBlocks

  if (pageLimit !== undefined && rowKeys && rowKeys.every(key => rowCache!.blocks.has(key))) {
    const cachedBlocks = [...headerBlocks, ...rowKeys.map(key => rowCache!.blocks.get(key)!)]
    const pagination = prepareScorePagination(cachedBlocks, { immutableBlocks: true })({ pageHeight: Math.floor(options.width * A4_CONTENT_ASPECT_RATIO),
      margin, gap: options.coreGap ?? scoreVerticalSpacing().minimum, headerGap: nativeHeaderGap() })
    if (timings) timings.pageBoundCachedPaginationChecks = (timings.pageBoundCachedPaginationChecks ?? 0) + 1
    if (pagination.heights.length > pageLimit) {
      if (timings) timings.pageBoundCachedRejections = (timings.pageBoundCachedRejections ?? 0) + 1
      throw Object.assign(new Error('Cached row geometry exceeds the greedy page ceiling'), {
        code: 'M3N_PAGE_BOUND_REJECTED', pageCount: pagination.heights.length })
    }
  }
  if (options.numericLayout && rowCache) rowCache.rows ??= new Map()
  for (const {key,block} of proxyPlacements.values()) {
    rowCache!.blocks.set(key,block)
    if (timings) timings.proxyPlacementHits=(timings.proxyPlacementHits ?? 0)+1
  }
  const proxyRows = measurement && preparation && (scoreWidthPolicyState()).__m3nExperimentalRowReuse
    ? preparation.proxyRows ??= new Map() : undefined
  // In the explicit experiment, relation heights belong to the row template;
  // width-dependent endpoint spans no longer force new glyph arrangements.
  // Exact measurements still key row blocks by their complete dependencies.
  const proxyKeys = proxyRows ? systems.map(system => scoreWidthProxyKey(minimumNoteGap, minimumNoteGapFloor, options.equalMeasures ?? false, nativeRowIdentity(system.measures),system.arcContinuationLeft)) : undefined
  if (proxyRows && rowKeys) for (const system of systems) {
    if (rowCache!.blocks.has(rowKeys[system.index]!)) continue
    const saved = proxyRows.get(proxyKeys![system.index]!)
    if (!saved) continue
    const left = system.measures[0]!.start, right = system.measures.at(-1)!.end
    const warp = <T extends NativeInk>(pieces: readonly T[]) => proxyScoreWidthInk(pieces,saved.left,saved.right,left,right)
    rowCache!.blocks.set(rowKeys[system.index]!, { ...saved.block,
      ink: warp(saved.block.ink ?? []), boundaryInk: warp(saved.block.boundaryInk ?? []), edgeInk: warp(saved.block.edgeInk ?? []) })
    if (timings) timings.proxyRowHits = (timings.proxyRowHits ?? 0) + 1
  }
  const reused = new Set<NativeSystem>()
  if (options.numericLayout && rowKeys) for (const system of systems) {
    const snapshot = measurement ? undefined : rowCache!.rows!.get(rowKeys[system.index]!)
    if ((proxyRows || measurement) ? rowCache!.blocks.has(rowKeys[system.index]!) : snapshot) {
      reused.add(system)
      if (!proxyRows && !measurement && snapshot) restoreNativeRow(system, snapshot)
    }
  }
  const activeSystems = systems.filter(system => !reused.has(system))
  if (timings) timings.numericRowCacheHits = (timings.numericRowCacheHits ?? 0) + reused.size
  const relationBounds = new Map<NativeSystem, NativeRegion[]>()
  const annotationSystems=new Set<NativeSystem>(),regionSystems=new Set<NativeSystem>()
  for(const system of activeSystems)for(const measure of system.measures)for(const column of measure.columns)for(const glyph of column.glyphs) {
    if(glyph.annotations.length){annotationSystems.add(system);regionSystems.add(system)}
    if(glyph.marks.some(name=>!nativeInnerMark(name)))regionSystems.add(system)
  }
  for (const system of activeSystems) {
    if(!regionSystems.has(system)){relationBounds.set(system,[]);continue}
    const regions: NativeRegion[] = system.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))
      .flatMap(g => [
        ...(g.musicInk ?? [{ left: -(g.inkLeft ?? g.left), right: g.inkRight ?? g.right, top: -(g.musicTop ?? g.top), bottom: g.musicBottom ?? g.bottom }])
          .map(ink => ({ lane: g.lane, left: g.x + ink.left, right: g.x + ink.right, top: -ink.top })),
        ...g.controls.flatMap(placedNativeControlInk).map(ink => ({ lane: g.lane, left: ink.left, right: ink.right, top: -ink.top })),
      ])
    for (const [index] of system.measures.entries()) for (const lane of system.lanes) {
      for (const bar of nativeLaneBarPositions(system.measures, index, lane.id)) {
        const ink = nativeBarInk(bar.kind, bar.x, 0, measurer)
        regions.push({ lane: lane.id, left: ink.left, right: ink.right, top: -ink.top, headingClearance: nativeStyle.headingBarGap })
      }
    }
    relationBounds.set(system, regions)
  }
  for (const system of activeSystems) placeNativeBarLabels(system, relationBounds.get(system)!, measurer, Boolean(options.measureNumbers), options.width)
  const relationsStarted = timings ? performance.now() : 0
  // Populate peers before measuring any relation; adjacent groups share height.
  for (const relation of relations) {
    const first = systemOf.get(relation.first), last = systemOf.get(relation.last)
    if (first === undefined || last === undefined) continue
    for (let index = first; index <= last; index++) {
      if (relation.kind === 'inst' && index !== first && index !== last) continue
      if (!proxyRows || !reused.has(systems[index]!)) systems[index]!.relations.push(relation)
    }
  }
  for(const system of activeSystems){cacheNativeTuplets(system);cacheNativeArcObstacles(system)}
  if (!proxyRows && !measurement) for (const system of reused) restoreNativeRowRelations(system, rowCache!.rows!.get(rowKeys![system.index]!)!)
  for (const relation of relations) {
    const first = systemOf.get(relation.first), last = systemOf.get(relation.last)
    if (first === undefined || last === undefined) continue
    for (let index = first; index <= last; index++) {
      if (relation.kind === 'inst' && index !== first && index !== last) continue
      const system = systems[index]!
      if (reused.has(system)) continue
      const lane = system.lanes.find(lane => lane.id === relation.first.lane)
      if (lane) {
        const placed = placeNativeRelation(relation, system, measurer, systems)
        system.relationLayout ??= new Map()
        system.relationLayout.set(relation, placed)
        const top = -placed.ink.top
        lane.top = Math.max(lane.top, top)
        lane.bodyBottom = Math.max(lane.bodyBottom ?? 0, placed.ink.bottom)
        const bounds = relationBounds.get(system) ?? []
        // Parentheses are two separate endpoints, not a painted obstacle
        // across the enclosed music. Tuplets retain their complete rhythm
        // group for expression ordering; curves keep local ribbon queries.
        if(regionSystems.has(system)) {
          const pieces = relation.kind === 'inst' ? placed.pieces ?? nativeSvgPieces(placed.svg, measurer) : [placed.ink]
          bounds.push(...pieces.map(ink => ({ lane: lane.id, left: ink.left, right: ink.right, top: -ink.top, arc: placed.arc })))
        }
        relationBounds.set(system, bounds)
      }
    }
  }
  releaseNativeHairpins(systems)
  for(const system of activeSystems){releaseNativeTuplets(system);releaseNativeArcObstacles(system)}
  recordPart('relationsMs', relationsStarted)
  // Single-note marks already belong to the measured note and its arc port.
  // Dynamics and expression text clear relations outside that local stack.
  for (const system of activeSystems) {
    if(!regionSystems.has(system))continue
    const regions = relationBounds.get(system) ?? []
    const outerMarks = system.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))
      .flatMap(glyph => glyph.marks.filter(name => !nativeInnerMark(name)).map(name => ({ glyph, name })))
      .sort((a, b) => nativeMarkRank(a.name) - nativeMarkRank(b.name))
    // Local marks and tuplet brackets have already entered regions, including
    // a neighboring note's ornament or fingering that overlaps this expression.
    for (const { glyph, name } of outerMarks) {
      const ink = nativeMarkInk(name, measurer)
      const x = Math.max(margin - ink.left, Math.min(glyph.x, options.width - margin - ink.right))
      const left = x + ink.left, right = x + ink.right
      const top = Math.max(0, ...regions.filter(r => r.lane === glyph.lane && r.right >= left && r.left <= right).map(r => nativeRegionTop(r, left, right)))
      const mark = nativeMarkStack([name], top, measurer).items[0]!
      mark.x = x - glyph.x
      mark.left += mark.x; mark.right += mark.x
      glyph.markLayout ??= []; glyph.markLayout.push(mark)
      glyph.top = Math.max(glyph.top, -mark.top)
      regions.push({ lane: glyph.lane, left, right, top: -mark.top })
      const lane = system.lanes.find(l => l.id === glyph.lane)!
      lane.top = Math.max(lane.top, -mark.top)
    }
    relationBounds.set(system, regions)
  }
  // Endings share measured geometry across wrapping and pagination.
  const voltasStarted = timings ? performance.now() : 0
  placeNativeVoltas(systems, relationBounds, measurer, options.width, new Set(activeSystems))
  recordPart('voltasMs', voltasStarted)
  // Place chord names before local descriptions and section headings.
  for (const system of activeSystems) {
    if(!annotationSystems.has(system))continue
    const regions = relationBounds.get(system) ?? []
    relationBounds.set(system, regions)
    placeNativeAnnotations(system, regions, measurer, options.width, margin, false)
  }
  for (const system of activeSystems) placeNativeNavigation(system)
  const lyricsStarted = timings ? performance.now() : 0
  for (const system of activeSystems) for (const lane of system.lanes) placeNativeLyrics(system, lane, measurer)
  recordPart('lyricsPlacementMs', lyricsStarted)
  for (const system of activeSystems) {
    if(!annotationSystems.has(system))continue
    const hasHeading = system.measures.some(measure => measure.columns.some(column => column.glyphs.some(glyph => glyph.event?.sectionLabelBreakAfter)))
    const coreTops = hasHeading ? new Map([...nativeLanePieces(system, measurer, true)]
      .map(([lane, pieces]) => [lane, Math.max(0, ...pieces.map(piece => -piece.top))])) : undefined
    placeNativeAnnotations(system, relationBounds.get(system)!, measurer, options.width, margin, true, coreTops)
  }
  record('decorationsLyricsMs')
  const rowBlockFor = (system: NativeSystem): ScorePageBlock => {
    if (options.numericLayout) {
      if (reused.has(system)) return rowCache!.blocks.get(rowKeys![system.index]!)!
      const block = nativeRowGeometry(system, measurer, margin)
      if (proxyRows && !proxyRows.has(proxyKeys![system.index]!)) proxyRows.set(proxyKeys![system.index]!, {
        left:system.measures[0]!.start,right:system.measures.at(-1)!.end,block })
      if (rowKeys) {
        rowCache!.blocks.set(rowKeys[system.index]!, block)
        // Measurement publishes detached pagination geometry. Renderable
        // layouts also need glyph snapshots when restoring an exact row.
        if (!proxyRows && !measurement) rowCache!.rows!.set(rowKeys[system.index]!, captureNativeRow(system))

      }
      return block
    }
    const height = placeNativeLanes(system)
    let geometryStarted = timings ? performance.now() : 0
    const pieces = nativeLanePieces(system, measurer)
    if (timings) { timings.laneInkMs = (timings.laneInkMs ?? 0) + performance.now() - geometryStarted; geometryStarted = performance.now() }
    const core = nativeSystemCore(system, measurer) ?? { top: 0, bottom: height }
    if (timings) timings.coreInkMs = (timings.coreInkMs ?? 0) + performance.now() - geometryStarted
    const ink = system.lanes.flatMap(lane => (pieces.get(lane.id) ?? []).map(piece => ({ ...piece, top: piece.top + lane.y, bottom: piece.bottom + lane.y })))
    ink.push(...nativeSvgPieces(nativeVoiceConnectorSvg(system, margin, measurer), measurer))
    const boundaryInk = (system.decorationLayout ?? []).filter(decoration => isNativeMeasureNumber(decoration))
      .flatMap(decoration => {
        const y = system.lanes.find(lane => lane.id === decoration.lane)!.y
        return nativeSvgPieces(decoration.svg, measurer).map(piece => ({ ...piece, top: piece.top + y, bottom: piece.bottom + y }))
      })
    const coreGapScale = 1
    const block = { height, baseline: system.lanes[0]?.y ?? 0, core, coreGapScale, ink, boundaryInk, coreGapBefore: system.measures[0]?.coreGapBefore }
    if (rowKeys) rowCache!.blocks.set(rowKeys[system.index]!, block)
    return block
  }
  const headers = headerBlocks
  const blocks: ScorePageBlock[] = [...headers]
  const sources = [...headers, ...systems.map((system, index) => {
    const make = () => blocks[headers.length + index] = rowBlockFor(system)
    // A rejected prefix never asks for the remaining exact row geometry.
    // Every source is resolved before a successful layout is published.
    return pageLimit !== undefined && options.numericLayout ? make : make()
  })]
  return finishLayout(blocks,systems,pageLimit,sources)
  } }
}

/** Reuse measured rows and ink; only vertical coordinates change. */
export { nativeContinuousPagination, repaginateNativeLayout, reflowNativeContinuousLayout } from './native-layout-pagination.js'
