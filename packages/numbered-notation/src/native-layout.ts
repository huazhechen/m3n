import { createWidthGeometryCache } from './layout/width-candidate-policy.js'
import { validateScoreSpacingTiers } from './layout/policy.js'
import { scoreHorizontalComfort } from './layout/policy.js'
import { fitNaturalScoreRow, scoreEndingProbeWidth, selectScoreEndingWidth } from './layout/last-line-width.js'
import type { ScoreSpacingRow } from './layout/quality.js'
import { prepareScoreSemantics, assertScoreSemantics, hasPassKeys } from '@m3n/notation'
import { keyedDisplayPerformance } from './display-performance.js'
import { scoreTierDensityTarget, planScoreTierCandidates, prepareScoreRowSearch } from './layout/tier-breaking.js'
import { scorePageGeometry } from './layout/page-geometry.js'
import { visitScoreNeighbors, singlePageProof } from './layout/single-page-neighbors.js'
import { ScoreBreakPlanCache, ScoreRowGeometryCache } from './layout/row-geometry-cache.js'
import { type NativeGapTrial, type NativePageTrialCache } from './native-page-trial.js'
import { minimumScorePlanBound } from './layout/spacing-trials.js'
import { solveScoreTrials, minimumScoreTrialBound } from './layout/trial-search.js'
import { startsNativeSection, nativeRowIdentity, breakMeasures } from './native-line-graph.js'
import { repaginateNativeLayout } from './native-layout-pagination.js'
import { relationsFor, reserveInstrumentalEndpoints } from './native-relation-plan.js'
import { cacheNativeArcObstacles, releaseNativeArcObstacles } from './native-arc.js'
import { nativeRowCacheKeys, captureNativeRowHorizontal, restoreNativeRowHorizontal, captureNativeRow, restoreNativeRow, restoreNativeRowRelations } from './native-row-cache.js'
import { nativeRowGeometry, nativeRowCoreLowerBound } from './native-row-geometry.js'
import { scoreVerticalSpacing, scoreFixedVerticalSpacing, scoreBarlineGap } from './layout/policy.js'
import { SCORE_NUMBER_FONT } from './font-family.js'
import { scoreNumberedFontCost, scorePageCost, scoreVoltaSplits } from './layout/quality.js'
import { nativeLayoutQuality } from './native-quality.js'
import { fontDesignMeasurer } from './font-design.js'
import { A4_CONTENT_ASPECT_RATIO } from '@m3n/notation'
import { nativeBarInk, nativeLaneBarPositions } from './native-bars.js'
import { nativeArcEntrySpan, nativeHeaderGap, nativeStyle, nativeVoicePrefixWidth } from './native-style.js'
import { placeNativeNavigation, placeNativeBarLabels } from './native-system-labels.js'
import { placeNativeVoltas } from './native-volta-layout.js'
import { cacheNativeLyricHeights, releaseNativeLyricHeights, placeNativeLyrics } from './native-lyrics.js'
import { cacheNativeHairpins, releaseNativeHairpins } from './native-hairpin.js'
import { cacheNativeTuplets, releaseNativeTuplets } from './native-tuplet.js'
import { placeNativeRelation } from './native-relations.js'
import { nativeInnerMark, nativeMarkRank, nativeOuterMark } from './native-marks.js'
import { nativeSvgPieces } from './native-ink.js'
import { placeNativeAnnotations, nativeRegionTop, type NativeRegion } from './native-annotations.js'
import { type ScoreDocument } from '@m3n/notation'
import { prepareScorePagination, type ScorePageBlock } from './layout/pagination.js'
import { nativeHeaderGeometry } from './native-header.js'
import { type ScoreLineCandidate } from './layout/line-breaking.js'
export { wrapNativeText } from './native-header.js'
import { cacheNativeHorizontal, type NativeHorizontalTemplates, measureNativeHorizontal, nativeHorizontalSpacing, nativeRhythmicSpacing, nativeInheritedLineWidth, placeNativeHorizontal } from './native-horizontal.js'
import { CanvasTextMeasurer, DefaultTextMeasurer, NumberedTextMeasurementCache } from './native-measure.js'
import { projectNativeScore, cloneNativeProjection, NativePlacementWorkspace, type NativeGlyph, type NativeColumn, type NativeMeasure, type NativeProjection } from './native-model.js'
import { nativeLanePieces } from './native-lanes.js'
import { placedNativeControlInk } from './native-controls.js'
import { nativeCoreInkBox } from './native-core.js'
import { scoreTwoPageTurnCanWin, scorePageFloorCanWin, scoreCorePageLowerBound } from './layout/height-feasibility.js'
import { scoreLayoutConfig } from './score-layout-config.js'

export type { NativeRenderOptions, NativeRelation, NativeLane, NativeSystem, NativePage, NativeLayout } from './native-layout-model.js'
import type { NativeRenderOptions, NativeRelation, NativeSystem, NativeLayout } from './native-layout-model.js'

function validate(options: NativeRenderOptions) {
  validateScoreSpacingTiers(options.spacingTiers, nativeStyle.noteGapCandidates)
  if (options.transpose !== undefined && !Number.isInteger(options.transpose)) throw new Error('谱面移调必须为整数半音数。')
  if (options.tempoScale !== undefined && (!Number.isFinite(options.tempoScale) || options.tempoScale <= 0)) throw new Error('显示速度倍率必须为正有限数值。')
  if (!Number.isFinite(options.width)) throw new Error('简谱宽度必须为有限数值。')
  if (options.minimumLyricGap !== undefined && (!Number.isFinite(options.minimumLyricGap) || options.minimumLyricGap < 0)) throw new Error('歌词最小间距必须为非负有限数值。')
  for (const value of [options.pageMargin, options.coreGap]) if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new Error('简谱页边距和行距必须为非负有限数值。')
  if (options.minimumNoteGap !== undefined && (!Number.isFinite(options.minimumNoteGap) || options.minimumNoteGap < 0)) throw new Error('最小音符间距必须为非负有限数值。')
  if (options.lineBreakMinimumNoteGap !== undefined && !nativeStyle.noteGapCandidates.includes(options.lineBreakMinimumNoteGap)) throw new Error(`断行档位必须为${nativeStyle.noteGapCandidates.join('、')}。`)
  if (options.wrapWidthRatio !== undefined && (!Number.isFinite(options.wrapWidthRatio) || options.wrapWidthRatio <= 0 || options.wrapWidthRatio > 1)) throw new Error('wrapWidthRatio 必须大于 0 且不大于 1。')
}

export { NativeLayoutTask } from './native-layout-task.js'
import { NativeLayoutPreparation } from './native-layout-task.js'

export function layoutNativeScore(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>): NativeLayout {
  return selectNativeLayout(document, supplied, timings, false)
}

/** Detached partition descriptors never retain mutable measurement glyphs. */
type NativePartition = readonly (readonly (Pick<NativeMeasure, 'id' | 'continuation' | 'lastFragment' | 'breakBefore' | 'breakAfter' | 'coreGapBefore'> & {
  columns: readonly { glyphs: readonly { id: string }[] }[]
})[])[]

function nativeMeasurement(layout: NativeLayout) {
  const partition: NativePartition = layout.systems.map(system => system.measures.map(measure => ({
    id: measure.id, continuation: measure.continuation, lastFragment: measure.lastFragment,
    breakBefore: measure.breakBefore, breakAfter: measure.breakAfter, coreGapBefore: measure.coreGapBefore,
    columns: measure.continuation || !measure.lastFragment
      ? measure.columns.map(column => ({ glyphs: column.glyphs.map(glyph => ({ id: glyph.id })) })) : [],
  })))
  return { quality: nativeLayoutQuality(layout), pageCount: layout.pages.length, systemCount: layout.systems.length,
    width: layout.options.width, margin: layout.margin, pagination: layout.pagination,
    selection: { partition, minimumNoteGap: layout.options.minimumNoteGap, lineDensityTarget: layout.options.lineDensityTarget, breakSpacing: layout.breakSpacing, minimumLyricGap: layout.options.minimumLyricGap } }
}

/** Measurement publishes detached geometry and decisions, never arena glyphs. */
export function measureNativeLayout(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>) {
  return nativeMeasurement(selectNativeLayout(document, supplied, timings, true))
}

/** Materialize the exact winning partition with independently owned glyphs. */
export function materializeNativeMeasurement(document: ScoreDocument, supplied: NativeRenderOptions, measurement: Pick<ReturnType<typeof measureNativeLayout>, 'selection'>, timings?: Record<string, number>) {
  const cache = supplied.textMeasurementCache ?? new NumberedTextMeasurementCache()
  const options = { ...supplied, minimumLyricGap: measurement.selection.minimumLyricGap ?? supplied.minimumLyricGap, minimumNoteGap: measurement.selection.minimumNoteGap, lineDensityTarget: measurement.selection.lineDensityTarget, textMeasurementCache: cache }
  const preparation: NativeLayoutPreparation = supplied.layoutTask?.preparationFor(document, options, cache) ?? new NativeLayoutPreparation(supplied.width)
  try {
    const layout = layoutNativeScoreAtGap(document, options, timings, preparation, measurement.selection.partition)
    layout.breakSpacing = measurement.selection.breakSpacing
    return layout
  } finally { releaseNativeLyricHeights(options.textMeasurer ?? preparation.runtimeMeasurer?.value) }
}

function selectNativeLayout(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined,
  measurement: boolean): NativeLayout {
  const prepared = prepareNativeLayoutSelection(document, supplied, timings, measurement)
  try { return prepared.complete() } finally { prepared.dispose() }
}

const nativeWidthGeometry = createWidthGeometryCache(() => ({
  equivalentRows: new Map<number, NativePageTrialCache>(),
  partitions: new ScoreBreakPlanCache<NativeLayout>(),
  searches: new Map<number, NativeCanonicalTrials['searches']>(),
}))

/** Horizontal plans retain unplaced immutable projections until completed. */
function prepareNativeLayoutSelection(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined,
  measurement: boolean) {
  validate(supplied)
  const cache = supplied.textMeasurementCache ?? new NumberedTextMeasurementCache()
  if (cache.synchronizeFonts() && timings) timings.textMeasureCacheResets = (timings.textMeasureCacheResets ?? 0) + 1
  supplied = { ...supplied, textMeasurementCache: cache }
  const taskPreparationStarted = timings ? performance.now() : 0
  const preparation:NativeLayoutPreparation = supplied.layoutTask?.preparationFor(document, supplied, cache) ?? new NativeLayoutPreparation(supplied.width)
  if (timings) timings.taskPreparationMs = (timings.taskPreparationMs ?? 0) + performance.now() - taskPreparationStarted
  const preparations = new Set([preparation])
  try {
  // Three tiers propose partitions; canonical page bounds can skip engraving.
  // Continuous trials use their actual unbounded canvas; paged trials include paper cost.
  const gaps = supplied.minimumNoteGap !== undefined ? [supplied.minimumNoteGap]
    : supplied.lineBreakMinimumNoteGap !== undefined ? [supplied.lineBreakMinimumNoteGap] : nativeStyle.noteGapCandidates
  const rules = supplied.spacingTiers ?? gaps.map(noteGap => ({ noteGap, lyricGap: supplied.minimumLyricGap ?? 0 }))
  // In an instrumental score both lyric settings describe identical glyphs.
  // Keep the selected tier's original metadata on the returned measurement.
  const instrumental = measurement && !document.lyrics.length
  const { equivalentRows, partitions, searches } = nativeWidthGeometry()
  const canonicalTrials = new Map<number, NativeCanonicalTrials>()
  const trials = rules.flatMap(({ noteGap: minimumNoteGap, lyricGap: minimumLyricGap }) => {
    const geometryGap = instrumental ? supplied.minimumLyricGap ?? 0 : minimumLyricGap
    const options = { ...supplied, minimumLyricGap: geometryGap }
    const tierPreparation = geometryGap === (supplied.minimumLyricGap ?? 0) ? preparation
      : supplied.layoutTask?.preparationFor(document, options, cache) ?? new NativeLayoutPreparation(supplied.width)
    preparations.add(tierPreparation)
    let canonical = canonicalTrials.get(geometryGap)
    if (!canonical) {
      canonical = new NativeCanonicalTrials(searches.get(geometryGap))
      searches.set(geometryGap, canonical.searches)
      canonicalTrials.set(geometryGap, canonical)
    }
    const lineDensityTarget = supplied.lineDensityTarget ?? (supplied.minimumNoteGap === undefined
      ? scoreTierDensityTarget(minimumNoteGap, nativeStyle.noteGapCandidates) : undefined)
    const trial = prepareNativeScoreAtGap(document,
      { ...options, coreGap: supplied.paged ? undefined : supplied.coreGap, minimumNoteGap, lineDensityTarget }, timings, tierPreparation, measurement,
      supplied.minimumNoteGap === undefined ? 'plan' : undefined, canonical)
    return [trial, ...(trial.neighbors ?? [])].map(trial => ({
      spacing: minimumNoteGap, minimumLyricGap, preparation: tierPreparation, trial,
      systemCount: trial.systemCount, singlePage: trial.singlePage, tierCost: trial.tierCost, totalCost: trial.tierTotalCost,
    }))
  })
  type Proposal = typeof trials[number]
  const deferred = trials.some(item => item.trial.expand)
  const expand = (seed: Proposal, maximum: () => number, offer: (plan: Proposal) => void) => {
    seed.trial.expand?.(maximum, trial => offer({ ...seed, trial, systemCount: trial.systemCount,
      singlePage: true, tierCost: trial.tierCost, totalCost: trial.tierTotalCost }))
  }
  return {
    pilotOccupancy: trials[0]?.trial.pilotOccupancy,
    rowCount: trials.reduce((min, { trial }) => Math.min(min, trial.systemCount), Infinity),
    horizontalLowerBound: deferred ? scoreNumberedFontCost(supplied.width) : trials.reduce((min, { trial }) => Math.min(min, trial.tierTotalCost), Infinity),
    lowerBound: () => minimumScoreTrialBound(trials, minimumScorePlanBound(trials, item => item.totalCost,
      item => supplied.paged ? item.trial.fixedPageFloor() : 1), expand),
    dispose: () => { for (const item of preparations) releaseNativeLyricHeights(supplied.textMeasurer ?? item.runtimeMeasurer?.value) },
    complete: (): NativeLayout => {
  let oversized: { index: number; error: Error; minimumNoteGap: number; minimumLyricGap: number; preparation: NativeLayoutPreparation; partition: NativeGapTrial['partition'] } | undefined
  const winner = solveScoreTrials(trials, supplied.width, supplied.paged, item => item.tierCost,
    ({ spacing: minimumNoteGap, minimumLyricGap, preparation: tierPreparation, trial }, index, ceiling, maximumCost) => {
    if (ceiling !== undefined && (measurement || trial.singlePage)) {
      const started = timings ? performance.now() : 0
      let impossible = false
      let pageFloor = Infinity
      try {
        pageFloor = trial.fixedPageFloor(ceiling, Number.isFinite(maximumCost) ? maximumCost : undefined)
        impossible = pageFloor > ceiling
      }
      catch { /* An unavailable proof must fall back to exact completion. */ }
      if (timings) timings.fixedPlanPageBoundMs = (timings.fixedPlanPageBoundMs ?? 0) + performance.now() - started
      // The fixed page proof is an admissible page-count lower bound. Since
      // every remaining quality term is nonnegative, its paper cost can reject
      // the trial before constructing mutable row geometry.
      if (!impossible && Number.isFinite(maximumCost) && Number.isFinite(pageFloor)) {
        const lower = trial.tierTotalCost + scorePageCost(pageFloor)
        const tolerance = 512 * Number.EPSILON * Math.max(1, Math.abs(lower), Math.abs(maximumCost))
        if (lower > maximumCost + tolerance) {
          impossible = true
          if (timings) timings.fixedPlanCostBoundPrunes = (timings.fixedPlanCostBoundPrunes ?? 0) + 1
        }
      }
      if (impossible) {
        if (timings) timings.fixedPlanPageBoundPrunes = (timings.fixedPlanPageBoundPrunes ?? 0) + 1
        return undefined
      }
    }
    let candidate: NativeLayout
    try {
      const geometryGap = instrumental ? supplied.minimumLyricGap ?? 0 : minimumLyricGap
      const key = [String(geometryGap), ...trial.partition.map(row => nativeRowIdentity(row))]
      let rowCache = equivalentRows.get(geometryGap)
      if (!rowCache) { rowCache = { blocks: new Map(), equivalentRows: new ScoreRowGeometryCache(), unifiedSpacing: supplied.minimumNoteGap === undefined }; equivalentRows.set(geometryGap, rowCache) }
      const saved = partitions.get(key)
      if (trial.singlePage && saved && saved.pages.length > 1) return undefined
      candidate = saved ?? trial.complete(rowCache, ceiling, maximumCost - trial.tierTotalCost)
      if (!saved) {
        partitions.set(key, candidate)
        if (timings) timings.completedLayoutTrials = (timings.completedLayoutTrials ?? 0) + 1
      }
      else if (timings) timings.equivalentPlanHits = (timings.equivalentPlanHits ?? 0) + 1
    }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'M3N_PAGE_BOUND_REJECTED') {
        if (timings) timings.pageCountTierPrunes = (timings.pageCountTierPrunes ?? 0) + 1
        return undefined
      }
      if (error instanceof Error && error.message.includes('单个谱行')) {
        if (!oversized || index < oversized.index) oversized = { index, error, minimumNoteGap, minimumLyricGap, preparation: tierPreparation, partition: trial.partition }
        return undefined
      }
      throw error
    }
    const horizontal = trial.horizontalCost
    const voltaSplitCost = scoreVoltaSplits(candidate.systems, measure => measure)
    const verticalCost = candidate.verticalCost ?? 0
    const bottomWhitespaceCost = candidate.options.paged ? candidate.bottomWhitespaceCost ?? 0 : 0
    const pageTurnCost = candidate.options.paged ? candidate.pageTurnCost ?? 0 : 0
    const quality = measurement ? {
      ...horizontal, voltaSplitCost, verticalCost, bottomWhitespaceCost, pageTurnCost,
      totalCost: (horizontal.spacingCost + voltaSplitCost) + horizontal.overflowCost
        + scoreNumberedFontCost(candidate.options.width) + verticalCost + bottomWhitespaceCost + pageTurnCost,
    } : nativeLayoutQuality(candidate)
    return { candidate, pages: candidate.pages.length, minimumLyricGap, quality }
  }, timings, deferred ? (index, maximum, offer) => expand(trials[index]!, maximum, offer) : undefined)
  const selected = winner?.trial.candidate
  const selectedSpacing = winner?.ranking.spacing ?? 0
  if (!selected) {
    if (!supplied.paged && oversized) {
      const canonical = supplied.minimumNoteGap === undefined
      const fallback = layoutNativeScoreAtGap(document, { ...supplied,
        minimumNoteGap: canonical ? nativeStyle.noteGapCandidates[0]! : oversized.minimumNoteGap, minimumLyricGap: oversized.minimumLyricGap }, timings, oversized.preparation,
        canonical ? oversized.partition : undefined)
      fallback.breakSpacing = oversized.minimumNoteGap
      return fallback
    }
    throw oversized?.error ?? new Error('简谱间距候选为空。')
  }
  const repaginationStarted = timings ? performance.now() : 0
  if (instrumental && winner) selected.options = { ...selected.options, minimumLyricGap: winner.trial.minimumLyricGap }
  selected.breakSpacing = selectedSpacing
  if (!measurement) repaginateNativeLayout(selected, supplied.paged, supplied.coreGap)
  if (timings) timings.repaginationMs = (timings.repaginationMs ?? 0) + performance.now() - repaginationStarted
  return selected
    },
  }
  } catch (error) {
    for (const item of preparations) releaseNativeLyricHeights(supplied.textMeasurer ?? item.runtimeMeasurer?.value)
    throw error
  }
}

export function prepareNativeMeasurement(document: ScoreDocument, supplied: NativeRenderOptions, timings?: Record<string, number>) {
  const prepared = prepareNativeLayoutSelection(document, supplied, timings, true)
  return {
    lowerBound: prepared.lowerBound,
    horizontalLowerBound: prepared.horizontalLowerBound,
    pilotOccupancy: prepared.pilotOccupancy,
    rowCount: prepared.rowCount,
    dispose: prepared.dispose,
    complete: () => {
      return nativeMeasurement(prepared.complete())
    },
  }
}

function layoutNativeScoreAtGap(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined, preparation: NativeLayoutPreparation,
  partition?: NativePartition): NativeLayout {
  const layout=prepareNativeScoreAtGap(document, supplied, timings, preparation, false, partition).complete()
  repaginateNativeLayout(layout,supplied.paged,supplied.coreGap)
  return layout
}
// Canonical measurements are independent of the proposal tier. Share only
// within one width, lyric geometry and identical ordered fragment sequence.
class NativeCanonicalTrials extends ScoreBreakPlanCache<NativeGapTrial> {
  constructor(readonly searches = new Map<string, {
    search: ReturnType<typeof prepareScoreRowSearch>
    proof?: ReturnType<typeof singlePageProof>
  }>()) { super() }
}

// Unplaced projections are shared by deferred trials. Their relation endpoints
// and lookup tables stay immutable until a trial acquires its own glyphs.
const measuredProjectionPlans = new WeakMap<NativeProjection, {
  relations: NativeRelation[]
  incomingArcs: Map<NativeGlyph, NativeRelation[]>
  measures: Map<string, NativeMeasure>
  maximumLyricLayers: number
  independentRelations: boolean
}>()

function prepareNativeScoreAtGap(document: ScoreDocument, supplied: NativeRenderOptions, timings: Record<string, number> | undefined, preparation: NativeLayoutPreparation, measurement = false,
  fixedPartition?: 'plan' | NativePartition, canonicalTrials?: NativeCanonicalTrials, widthCache = preparation.widthCache): NativeGapTrial {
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
  const semantics = supplied.semantics ?? (preparation.semantics ??= prepareScoreSemantics(document))
  assertScoreSemantics(document, semantics)
  const expanded = preparation.projection ? preparation.expanded
    : supplied.fixedDo && (hasPassKeys(document) || document.orderKeys?.some(Boolean) || document.orderKeyOctaves?.some(octave => octave !== undefined && octave !== 4))
      ? keyedDisplayPerformance(document, semantics) : undefined
  if (expanded) document = expanded.document
  const minimumNoteGap = supplied.minimumNoteGap ?? nativeStyle.minimumNoteGap
  const minimumNoteGapFloor = supplied.minimumNoteGapFloor ?? 0
  if (!Number.isFinite(minimumNoteGapFloor) || minimumNoteGapFloor < 0 || minimumNoteGapFloor > minimumNoteGap) throw new Error('最小间距下限必须非负且不大于最小基础间距。')
  const options = { ...supplied, semantics: expanded ? semantics.unfolded : semantics, width: Math.max(nativeStyle.minimumWidth, Math.round(supplied.width)), minimumNoteGap, minimumNoteGapFloor, equalMeasures: supplied.equalMeasures ?? document.equalMeasures }
  const horizontalKey = `${minimumNoteGap}:${minimumNoteGapFloor}:${options.minimumLyricGap ?? 0}:${options.equalMeasures ?? false}`
  const measuredProjection = preparation.measuredProjections.get(horizontalKey)
  let measurer = options.textMeasurer
  if(!measurer && preparation.runtimeMeasurer?.timings===timings)measurer=preparation.runtimeMeasurer?.value
  if (!measurer && !options.systemCjk) measurer = fontDesignMeasurer(options.textMeasurementCache, timings)
  if (!measurer && typeof window !== 'undefined' && typeof CanvasRenderingContext2D !== 'undefined') {
    const context = preparation.canvas ?? window.document.createElement('canvas').getContext('2d')
    if(context)preparation.canvas=context
    if (context) measurer = new CanvasTextMeasurer(context, timings, options.textMeasurementCache, true, options.systemCjk)
  }
  measurer ??= new DefaultTextMeasurer()
  const margin = Math.max(options.pageMargin ?? nativeStyle.defaultPageMargin, measurer.designMetrics ? nativeStyle.designInkEdgeGuard : 0)
  if (margin * 2 + nativeStyle.minimumContentWidth > options.width) throw new Error('简谱页边距过大。')
  if(!options.textMeasurer)preparation.runtimeMeasurer={timings,value:measurer}
  cacheNativeLyricHeights(measurer, preparation.lyricHeights)
  const projectionStarted = timings ? performance.now() : 0
  let projection: NativeProjection
  let borrowedGlyphs = Boolean(measuredProjection)
  if (preparation.projection) {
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
    preparation.projection = measured
    preparation.expanded = expanded
    preparation.semantics = semantics
    projection = cloneNativeProjection(measured)
  }
  recordPart('scoreProjectionMs', projectionStarted)
  // Relation identities, nesting and arc chains depend on musical inputs, not
  // the spacing trial. Only remap endpoints to this trial's private glyphs.
  const relationPreparationStarted = timings ? performance.now() : 0
  const projectionPlan = measuredProjection && measuredProjectionPlans.get(measuredProjection)
  let relations: NativeRelation[]
  if (projectionPlan) {
    relations = projectionPlan.relations
    if (timings) timings.relationPlanReuses = (timings.relationPlanReuses ?? 0) + 1
  } else if (preparation.relations) {
    relations = preparation.relations.map(relation => ({ ...relation, first: projection.glyphs[relation.first]!, last: projection.glyphs[relation.last]! }))
    if (!measuredProjection) reserveInstrumentalEndpoints(relations, projection)
    if (timings) timings.relationPlanReuses = (timings.relationPlanReuses ?? 0) + 1
  } else {
    relations = relationsFor(document, projection)
    const indices = new Map(projection.glyphs.map((glyph, index) => [glyph, index]))
    preparation.relations = relations.map(relation => ({ ...relation, first: indices.get(relation.first)!, last: indices.get(relation.last)! }))
    if (timings) timings.relationPlanBuilds = (timings.relationPlanBuilds ?? 0) + 1
  }
  for (const relation of relations) if (relation.openStart)
    relation.first.arcEntry = nativeArcEntrySpan()
  recordPart('relationPreparationMs', relationPreparationStarted)
  const available = options.width - 2 * margin
  const headerStarted = timings ? performance.now() : 0
  // A deferred candidate owns this width's header cache even after the task
  // prepares another width. Dynamic gap fits must not consult its new cache.
  const headerPreparation = widthCache.header
  const headerKey=`geometry:${minimumNoteGap}:${scoreVerticalSpacing().minimum}`
  let header=headerPreparation.get(headerKey) as ReturnType<typeof nativeHeaderGeometry>|undefined
  if(!header){header=nativeHeaderGeometry(headerDocument, options.width, margin, measurer, nativeHeaderGap(), options, headerPreparation, preparation.commonHeader);headerPreparation.set(headerKey,header)}
  recordPart('headerGeometryMs', headerStarted)
  const headerHeight = header.height
  const headerAtGap = (gap: number, numeric = false) => nativeHeaderGeometry(headerDocument, options.width, margin, measurer,
    nativeHeaderGap(gap), options, headerPreparation, preparation.commonHeader, numeric)
  let resolvedHeaderGap: number | undefined
  let resolvedHeader: ReturnType<typeof nativeHeaderGeometry>
  const resolvedHeaderAt = (gap: number) => {
    if (resolvedHeaderGap !== gap) { resolvedHeader = headerAtGap(gap, measurement); resolvedHeaderGap = gap }
    return resolvedHeader
  }
  record('projectionMs')
  // These minima depend on immutable music, gap and equal-measure settings,
  // never on page width. Keep an unplaced measured projection for each gap;
  // row splitting and final placement still belong to this candidate alone.
  let templates: NativeHorizontalTemplates | undefined = preparation.horizontalTemplates.get(horizontalKey)
  if (!templates) preparation.horizontalTemplates.set(horizontalKey, templates = new Map())
  cacheNativeHorizontal(options,templates)
  if (measuredProjection) {
    if (timings) timings.horizontalMeasureReuses = (timings.horizontalMeasureReuses ?? 0) + 1
  } else {
    measureNativeHorizontal(projection.measures, options)
    // Snapshot before any row is split or placed.
    preparation.measuredProjections.set(horizontalKey, cloneNativeProjection(projection))
  }
  record('horizontalMeasureMs')
  // A closing cross-row arc needs a full horizontal turn before its first
  // note. Reserve that space while choosing rows, rather than flattening it.
  let incomingArcs = projectionPlan?.incomingArcs ?? new Map<NativeGlyph, NativeRelation[]>()
  if (!projectionPlan) for(const relation of relations)if(relation.kind==='tie' || relation.kind==='slur') {
    const incoming=incomingArcs.get(relation.last)
    if(incoming)incoming.push(relation);else incomingArcs.set(relation.last,[relation])
  }
  const originalMeasures = projectionPlan?.measures ?? new Map(projection.measures.map(measure => [measure.id, measure]))
  const maxLyricLayers = projectionPlan?.maximumLyricLayers
    ?? projection.glyphs.reduce((max, glyph) => Math.max(max, glyph.lyrics.size), 0)
  const independentRelations = projectionPlan?.independentRelations
    ?? relations.every(relation => relation.kind === 'slur' || relation.kind === 'tie' || relation.kind === 'inst')
  if (measuredProjection && !projectionPlan)
    measuredProjectionPlans.set(measuredProjection, { relations, incomingArcs, measures: originalMeasures,
      maximumLyricLayers: maxLyricLayers, independentRelations })
  const spacingFor = (measures: NativeMeasure[]) => {
    const key = measures.every(measure => !measure.continuation && measure.lastFragment)
      ? `${horizontalKey}:${measures.map(measure => measure.id).join(':')}` : undefined
    if (key === undefined) return nativeHorizontalSpacing(measures, options)
    let spacing = preparation.spacings.get(key)
    if (!spacing) {
      spacing = nativeHorizontalSpacing(measures, options)
      preparation.spacings.set(key, spacing)
    }
    return spacing
  }
  const arcLeadingCache=preparation.arcLeading
  const arcLeading = (measures: NativeMeasure[]) => {
    const key=measures.length && measures.every(measure=>!measure.continuation && measure.lastFragment)
      ? `${horizontalKey}:${measures[0]!.id}:${measures.at(-1)!.id}` : undefined
    const saved=key===undefined ? undefined : arcLeadingCache.get(key)
    if(saved!==undefined)return saved
    const firstByLane = new Map<string, NativeGlyph>()
    for(const measure of measures)for(const column of measure.columns)for(const glyph of column.glyphs)
      if(!firstByLane.has(glyph.lane))firstByLane.set(glyph.lane,glyph)
    let leading=0
    for(const glyph of firstByLane.values())for(const relation of incomingArcs.get(glyph) ?? []) {
      if(!measures.some(measure=>measure.columns.some(column=>column.glyphs.includes(relation.first))))
        leading=Math.max(leading,nativeArcEntrySpan()-(glyph.musicLeft ?? glyph.left))
    }
    if(key!==undefined)arcLeadingCache.set(key,leading)
    return leading
  }
  let rowMinimums = preparation.rowMinimums.get(horizontalKey)
  if (!rowMinimums) preparation.rowMinimums.set(horizontalKey, rowMinimums = new Map())
  let graphCache = widthCache.lineGraphs.get(horizontalKey)
  if (!graphCache) widthCache.lineGraphs.set(horizontalKey, graphCache = new Map())
  const fixedRows = typeof fixedPartition === 'object' ? fixedPartition : undefined
  const linePlan: ReturnType<typeof breakMeasures> = fixedRows ? (() => {
    let end = 0
    const ends: number[] = [], candidates: ScoreLineCandidate[][] = []
    const lines = fixedRows.map(row => {
      const measures = row.map(fragment => {
        const measure = originalMeasures.get(fragment.id)!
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
      const density = spacingFor(measures).minimumWidth / Math.max(1, available - arcLeading(measures))
      candidates[start] = [{ end, density }]
      return { measures, density }
    })
    for (let i = 0; i < end; i++) candidates[i] ??= []
    return { lines, ends, candidates }
  })() : breakMeasures(projection.measures, available, options, arcLeading, timings, rowMinimums, undefined, graphCache)
  const { lines } = linePlan
  record('lineBreakMs')
  if (fixedPartition === 'plan') {
    const proposalStarted = timings ? performance.now() : 0
    const fragments = lines.flatMap(line => line.measures)
    const partitionFor = (ends: number[]) => {
      let start = 0
      return ends.map(end => { const row = fragments.slice(start, end); start = end; return row })
    }
    const canonicalFor = (partition: NativeGapTrial['partition'], retain = true) => {
      const key = partition.map(row => nativeRowIdentity(row))
      let trial = canonicalTrials?.get(key)
      if (!trial) {
        trial = prepareNativeScoreAtGap(headerDocument,
          { ...supplied, minimumNoteGap: nativeStyle.noteGapCandidates[0]!, lineDensityTarget: undefined }, timings, preparation, measurement, partition, undefined, widthCache)
        if (retain) canonicalTrials?.set(key, trial)
      }
      return trial
    }
    // The original partition maps split fragments to canonical glyphs once.
    // Its immutable row reader uses the same arc insets and lyric constraints
    // as every subsequent fixed partition, even for a loose proposal tier.
    const original = canonicalFor(partitionFor(linePlan.ends))
    const fragmentKey = JSON.stringify(fragments.map(fragment => nativeRowIdentity([fragment])))
    let context = canonicalTrials?.searches.get(fragmentKey)
    if (!context) {
      context = { search: prepareScoreRowSearch(fragments.length, scoreHorizontalComfort(), original.measureRow!) }
      canonicalTrials?.searches.set(fragmentKey, context)
    }
    const { search } = context
    // The core is a weighted average of column heights. Attachments and
    // additional lanes can only enlarge it. Missing ink leaves the original
    // zero bound in place, including for empty fragments.
    let minimumCore = Infinity
    if (options.paged) for (const fragment of fragments) {
      if (!fragment.columns.some(column => column.glyphs.length)) { minimumCore = 0; break }
      for (const column of fragment.columns) for (const glyph of column.glyphs) {
        const box = glyph.coreInk?.length ? nativeCoreInkBox(glyph.coreInk) : undefined
        minimumCore = Math.min(minimumCore, box ? Math.max(0, box.bottom) - Math.min(0, box.top) : 0)
      }
    }
    minimumCore = Number.isFinite(minimumCore) ? Math.max(0, minimumCore - 1e-7) : 0
    const plans = options.lineDensityTarget === undefined ? [linePlan.ends]
      : planScoreTierCandidates(linePlan.candidates, options.lineDensityTarget, supplied.neighboringRows !== false, linePlan.ends, search.intervalCost,
        options.paged ? fragments : undefined, options.paged ? search.maximumRows(options.width,
          Math.floor(options.width * A4_CONTENT_ASPECT_RATIO) - 2 * margin, scoreVerticalSpacing().minimum, minimumCore) : undefined, search.balanceCost)
    let expand: NativeGapTrial['expand']
    let proof: ReturnType<typeof singlePageProof> | undefined
    if (options.paged && options.lineDensityTarget !== undefined && supplied.neighboringRows !== false) {
      const lyrics = maxLyricLayers > 0
      const page = {
        available: original.singlePageHeight!, headerRows: original.headerRows, minimumCore,
        instrumentalSpacing: lyrics ? undefined : scoreVerticalSpacing(),
        lyricSpacing: lyrics ? scoreVerticalSpacing() : undefined,
        fullEnding: options.naturalSpacing ? undefined : search.fullEnding,
        fullEndingRow: (start: number, end: number) => original.rowLowerBound!(start, end, true),
        endingWidth: options.naturalSpacing ? undefined : original.endingWidth,
        sectionEnd: (end: number) => end === fragments.length || startsNativeSection(fragments[end]!, fragments[end - 1]),
        gap: scoreVerticalSpacing().minimum,
        row(start: number, end: number) {
          try { return original.rowLowerBound!(start, end) }
          catch {
            // Optional bounds may be unavailable. A zero core relaxes the
            // proof while keeping this path eligible for exact placement.
            return { height: 0, core: { top: 0, bottom: 0 } }
          }
        },
      }
      proof = context.proof ??= singlePageProof(fragments.length, page)
      expand = (maximum, offer) => visitScoreNeighbors(linePlan.candidates, plans, page, search, proof!,
        options.width, scoreNumberedFontCost(options.width), maximum, (ends, cost) => offer(propose(ends, cost)))
    }
    const propose = (ends: number[], cost?: ReturnType<typeof search.horizontal>): NativeGapTrial => {
      let canonical = ends === linePlan.ends ? original : undefined
      let partition: NativeGapTrial['partition'] | undefined
      const rows = () => partition ??= partitionFor(ends)
      // Thousands of single-page probes can fail after placement. Release
      // each probe's workspace immediately, retaining only shared row data.
      const singlePage = Boolean(cost)
      const resolve = () => singlePage ? canonicalFor(rows(), false) : canonical ??= canonicalFor(rows())
      const horizontal = cost ?? search.horizontal(ends)
      const tierCost = horizontal.spacingCost + horizontal.overflowCost
      const tierTotalCost = tierCost + scoreNumberedFontCost(options.width)
      const floor = singlePage ? undefined : canonical?.fixedPageFloor ?? original.pageProofFor!(ends, tierTotalCost)
      const fixedPageFloor: NativeGapTrial['fixedPageFloor'] = singlePage ? () => 1
        : (ceiling, cost) => {
          const pages = floor!(ceiling, cost)
          if (ceiling === 1 && pages <= 1 && expand && proof && !proof.fits(ends, tierTotalCost, cost)) return Infinity
          return pages
        }
      return { singlePage, get partition() { return rows() }, get pageFloor() { return resolve().pageFloor },
        fixedPageFloor,
        score: 1 / (1 + tierTotalCost), tierTotalCost, tierCost, horizontalCost: horizontal,
        systemCount: ends.length, complete: (cache?: NativePageTrialCache, ceiling?: number, budget?: number) => {
          const blocks = measurement && proof?.resolvedBlocks(ends)
          const reused = blocks && original.reuseRows?.(blocks, cache, ceiling, budget)
          if (reused) {
            if (timings) timings.resolvedPlanCacheHits = (timings.resolvedPlanCacheHits ?? 0) + 1
            return reused
          }
          return resolve().complete(cache, ceiling, budget,
            proof && ((i, block, width) => proof!.resolve(ends, i, block, width)))
        } }
    }
    const proposals = plans.map(ends => propose(ends))
    proposals[proposals.length - 1]!.expand = expand
    if (timings) {
      timings.neighborRowPlanningMs = (timings.neighborRowPlanningMs ?? 0) + performance.now() - proposalStarted
      timings.lineBreakProposals = (timings.lineBreakProposals ?? 0) + proposals.length
    }
    return Object.assign(proposals[0]!, { pilotOccupancy: proof && (() => proof.pilotOccupancy(plans)), neighbors: proposals.slice(1) })
  }
  const rhythmicGapFor=(measures:NativeMeasure[], width=available-arcLeading(measures), comfortWidth?: number)=>{
    const key=measures.every(m=>!m.continuation && m.lastFragment) ? `${horizontalKey}:${width}:${measures.map(m=>m.id).join(':')}` : undefined
    if(key!==undefined) {
      if(widthCache.unitGaps.has(key))return widthCache.unitGaps.get(key)!
      const gap=nativeRhythmicSpacing(measures,options,width,comfortWidth);widthCache.unitGaps.set(key,gap);return gap
    }
    return nativeRhythmicSpacing(measures,options,width,comfortWidth)
  }
  const systems: NativeSystem[] = lines.map(({ measures, density }, index) => {
    const spacing = rhythmicGapFor(measures)
    return { comfortWidth: spacing.comfortWidth, horizontalDensity: density, fullWidthRhythmicGap: spacing?.gap, fullWidthRhythmicGaps: spacing?.gaps,
      visualDensityCost: spacing?.visualDensityCost, fullWidthVisualDensityCost: spacing?.visualDensityCost,
      unitRhythmicGap: spacing?.gap, rhythmicGaps: spacing?.gaps,
      index, measures, lanes: [],
      top: 0, bottom: 0, page: 0, volta: measures.some(measure => measure.source.ending), relations: [] }
  })
  record('horizontalQualityMs')
  // Named sections are labels within a projected part; expanded performances
  // can also introduce part boundaries. Neither a phrase nor {br} ends a section.
  const startsSection = (current: NativeSystem, previous: NativeSystem) => {
    return startsNativeSection(current.measures[0]!, previous.measures.at(-1))
  }
  const systemOf = new Map<NativeGlyph, number>()
  const rowFor = (system: NativeSystem): ScoreSpacingRow => ({ ending: system.sectionEnding, gap: system.unitRhythmicGap,
    gaps: system.rhythmicGaps ?? [], visualDensityCost: system.visualDensityCost, width: system.targetWidth!, available: system.availableWidth! })
  const selectEnding = (measures: NativeMeasure[], full: ScoreSpacingRow, comfortWidth: number | undefined,
    preceding: readonly ScoreSpacingRow[], previous?: { measures: NativeMeasure[]; width: number }) => {
    const spacing = spacingFor(measures)
    if (spacing.minimumWidth >= full.width) return full
    const measure = (target: number) => ({ ...rhythmicGapFor(measures, target, comfortWidth), width: target, available: full.available })
    return options.naturalSpacing
      ? fitNaturalScoreRow(spacing.minimumWidth, full, measure, scoreHorizontalComfort())
      : selectScoreEndingWidth(spacing.minimumWidth,
        nativeInheritedLineWidth(spacing, full.width, spacingFor(previous!.measures), previous!.width),
        full, preceding, measure, scoreHorizontalComfort())
  }
  let preceding: ScoreSpacingRow[] = []
  for (const system of systems) {
    const previous = systems[system.index - 1], next = systems[system.index + 1]
    if (previous && startsSection(system, previous)) preceding = []
    const width = available - arcLeading(system.measures)
    system.availableWidth = width; system.targetWidth = width
    system.sectionEnding = !next || startsSection(next, system)
    if (system.sectionEnding && (options.naturalSpacing || (previous && !startsSection(system, previous)))) {
      const selected = selectEnding(system.measures, rowFor(system), system.comfortWidth, preceding,
        previous && { measures: previous.measures, width: previous.targetWidth! })
      system.targetWidth = selected.width
      system.unitRhythmicGap = selected.gap; system.rhythmicGaps = selected.gaps
      system.visualDensityCost = selected.visualDensityCost
    }
    preceding.push(rowFor(system))
  }
  const placementFrame = (system: NativeSystem) => {
    const leading = arcLeading(system.measures)
    if (leading > 0) {
      // The incoming ribbon owns the leading space, never the voice bracket.
      const hasBass = system.measures.some(m => m.columns.some(c => c.glyphs.some(g => g.lane === 'bass')))
      system.arcContinuationLeft = margin + (hasBass ? nativeVoicePrefixWidth() : 0)
    }
    return { x: margin + leading, width: system.targetWidth! }
  }
  const placeSystem = (system: NativeSystem,cache?:NativePageTrialCache) => {
    const {x,width} = placementFrame(system)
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
  let quality: ReturnType<typeof nativeLayoutQuality> | undefined
  const rank = () => quality ??= nativeLayoutQuality(horizontal)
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
    const maximumWidth=Math.max(scoreLayoutConfig.pageWidth.maximum,options.width)-2*margin-arcLeading(measures)
    const key=measures.every(measure=>!measure.continuation && measure.lastFragment) ? `${horizontalKey}:${maximumWidth}:${nativeRowIdentity(measures)}` : undefined
    let block=key===undefined ? undefined : preparation.fixedCoreBounds.get(key)
    if(!block) {
      block=nativeRowCoreLowerBound(measures,measurer,{...options,width:maximumWidth},templates)
      if(key!==undefined)preparation.fixedCoreBounds.set(key,block)
    }
    return block
  }
  const finishLayout = (blocks:ScorePageBlock[], measuredSystems:NativeSystem[], pageCeiling?:number,
    sources?: readonly (ScorePageBlock | (() => ScorePageBlock))[], paginationBudget?: number):NativeLayout => {
    const paginate = prepareScorePagination(sources ?? blocks, { immutableBlocks: true })
    const vertical = options.coreGap === undefined ? scoreVerticalSpacing() : scoreFixedVerticalSpacing(options.coreGap)
    const gap = options.coreGap ?? vertical!.minimum
    const pageFitStarted = timings ? performance.now() : 0
    const pagination = paginate({ pageHeight: options.paged ? Math.floor(options.width * A4_CONTENT_ASPECT_RATIO) : Infinity,
      margin, gap, vertical, pageCeiling, paginationBudget, headerGap: nativeHeaderGap(), headerGapRatio: 2 / 3, maxGap: options.coreGap ?? (options.paged ? vertical!.maximum : gap) })
    const resultSystems = measurement ? measuredSystems.map(system => ({ ...system,
      measures: system.measures.map(measure => ({ ...measure })) })) : measuredSystems
    const layout: NativeLayout = { document, headerDocument, projection, systems:resultSystems, pages: [], relations, options, measurer, headerHeight, margin,
      pagination: paginate, verticalBlocks: blocks, headerAtGap, headerBlocks: header.blocks }
    // Internal numeric trials need only page membership. The public entry point
    // fits the winner's vertical spacing and publishes coordinates exactly once.
    layout.verticalCost = pagination.verticalCost ?? 0
    layout.pageTurnCost = pagination.pageTurnCost ?? 0
    layout.bottomWhitespaceCost = pagination.bottomWhitespaceCost
    layout.pages = pagination.heights.map((height, index) => ({ index, width: options.width, height, systems: [], coreGap: pagination.coreGaps?.[index] }))
    if (timings) timings.pageFitMs = (timings.pageFitMs ?? 0) + performance.now() - pageFitStarted
    record('verticalPaginationMs')
    return layout
  }
  // All proposals share canonical fragment geometry. Keep each proof and
  // its optional stopping ceiling local to one partition.
  // Full-width proof rows belong to this canonical fragment sequence.
  // Check the numeric interval before slicing measures or deriving arc insets.
  const intervals = new Map<number, ScorePageBlock>()
  let descriptions = 0
  for (const glyph of projection.glyphs) if (glyph.annotations.length && ++descriptions >= 8) break
  const pageProofFor = (ends: number[], horizontalCost: number, placed = false): NativeGapTrial['fixedPageFloor'] => {
    const fixedPageFloors = new Map<number | undefined, { pages: number; canWin: (cost: number) => boolean }>()
    return (pageCeiling, maximumCost) => {
      const cached = fixedPageFloors.get(pageCeiling)
      if (cached !== undefined) {
        if (timings) timings.fixedPlanPageBoundCacheHits = (timings.fixedPlanPageBoundCacheHits ?? 0) + 1
        return maximumCost === undefined || cached.canWin(maximumCost) ? cached.pages : Infinity
      }
      const remember = (pages: number) => {
        const canWin = (maximumCost: number) => {
          if (pageCeiling !== undefined && pages > pageCeiling) return false
          if (pages === 2 && pageCeiling === 2 && !scoreTwoPageTurnCanWin(sources, { ...context, directional }, ends.length, i => {
            const first = plannedFragments[ends[i - 1] ?? 0]!
            return first.continuation ? first.pageTurn?.inside : first.pageTurn?.before
          }, horizontalCost, maximumCost, maxLyricLayers)) return false
          const possible = scorePageFloorCanWin(pages, pageCeiling ?? ends.length + 1, horizontalCost, maximumCost)
          if (!possible && timings) timings.fixedPlanCostBoundPrunes = (timings.fixedPlanCostBoundPrunes ?? 0) + 1
          return possible
        }
        fixedPageFloors.set(pageCeiling, {pages, canWin})
        return maximumCost === undefined || canWin(maximumCost) ? pages : Infinity
      }
      // Strong one-sided proofs are optional. Sparse descriptions rarely
      // strengthen enough row adjacencies to repay their preparation cost.
      const descriptionsProof = ends.length >= 8 && descriptions >= 8
      const directional = descriptionsProof || maxLyricLayers > 0
      const tupletsByFirst = descriptionsProof ? tupletIndex() : undefined
      let start = 0
      const blocks = ends.map((end, index) => {
        const first = start; start = end
        let saved: ScorePageBlock | undefined
        return () => {
          if (saved) return saved
          const interval = (first * (plannedFragments.length + 1) + end) * 2 + Number(descriptionsProof)
          if (!placed) {
            const cached = intervals.get(interval)
            if (cached) {
              if (timings) timings.fixedRowBoundCacheHits = (timings.fixedRowBoundCacheHits ?? 0) + 1
              return saved = cached
            }
          }
          const members = plannedFragments.slice(first, end)
          // Only a section ending may be shortened. Other rows have their
          // exact full frame before we know anything about the preceding rows.
          if (!placed && (end === plannedFragments.length || startsNativeSection(plannedFragments[end]!, members.at(-1)))) {
            saved = fixedCoreLowerBound(first, end)
            intervals.set(interval, saved)
            return saved
          }
          const leading = arcLeading(members), x = margin + leading
          const width = placed ? systems[index]!.targetWidth! : available - leading
          // The row identity includes split-fragment glyph identities, so it
          // remains a complete key even when a row contains continuations.
          // Reuse the immutable lower-bound geometry for those rows as well.
          const key = `${horizontalKey}:${options.width}:${margin}:${x}:${width}:${descriptionsProof}:${nativeRowIdentity(members)}`
          if (key !== undefined) {
            const cached = widthCache.fixedRowBounds.get(key)
            if (cached) {
              if (!placed) intervals.set(interval, cached)
              if (timings) timings.fixedRowBoundCacheHits = (timings.fixedRowBoundCacheHits ?? 0) + 1
              return saved = cached
            }
          }
          if (members.some(measure => measure.columns.some(column => column.glyphs.some(glyph => glyph.lyrics.size)))) {
            const floor = fixedCoreLowerBound(first, end)
            saved = nativeRowCoreLowerBound(members, measurer, { ...options, x, width }, templates, true, floor)
          } else saved = nativeRowCoreLowerBound(members, measurer, { ...options, x, width, tupletsByFirst, pageWidth: descriptionsProof ? options.width : undefined, margin }, templates, true)
          if (!placed) intervals.set(interval, saved)
          if (key !== undefined) widthCache.fixedRowBounds.set(key, saved)
          return saved
        }
      })
      const sources = [...header.blocks, ...blocks]
      const context = {
        immutableBlocks: true, pageHeight: Math.floor(options.width * A4_CONTENT_ASPECT_RATIO), margin,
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
    }
  }
  let attempted = false
  let placedProof: NativeGapTrial['fixedPageFloor'] | undefined
  let tuplets: Map<string, NativeRelation[]> | undefined
  function tupletIndex() {
    if (tuplets) return tuplets
    tuplets = new Map<string, NativeRelation[]>()
    for (const relation of relations) if (relation.kind === 'tuplet') {
      const peers = tuplets.get(relation.first.id)
      if (peers) peers.push(relation)
      else tuplets.set(relation.first.id, [relation])
    }
    return tuplets
  }
  return { partition: lines.map(line => line.measures),
    endingWidth(ends, first, index) {
      const preceding: ScoreSpacingRow[] = []
      let previous: { measures: NativeMeasure[]; width: number } | undefined
      for (let i = first; i <= index; i++) {
        const measures = plannedFragments.slice(ends[i - 1] ?? 0, ends[i]!)
        const width = available - arcLeading(measures)
        const rhythm = rhythmicGapFor(measures)
        const full = { ...rhythm, ending: i === index, width, available: width }
        if (i === index) return first === index && !options.naturalSpacing ? width
          : selectEnding(measures, full, rhythm.comfortWidth, preceding, previous).width
        preceding.push(full)
        previous = { measures, width }
      }
      throw new Error('Missing ending row')
    },
    reuseRows(blocks, cache, pageLimit, budget) {
      if (!cache?.headers || !cache.systems) return
      const known = blocks.map(block => cache.systems!.get(block))
      if (known.some(system => !system)) return
      stageStarted = timings ? performance.now() : 0
      return finishLayout([...cache.headers, ...blocks], known.map((system, index) => ({ ...system!, index })), pageLimit, undefined, budget)
    },
    headerRows: header.blocks.length,
    get singlePageHeight() {
      return Math.floor(options.width * A4_CONTENT_ASPECT_RATIO) - 2 * margin
        - header.blocks.reduce((height, block) => {
          const { top, bottom } = scorePageGeometry(block)
          return height + bottom - top + nativeHeaderGap()
        }, 0)
    },
    rowLowerBound(start, end, fullWidth = false) {
      const members = plannedFragments.slice(start, end)
      if (!fullWidth && (end === plannedFragments.length || startsNativeSection(plannedFragments[end]!, members.at(-1))))
        return fixedCoreLowerBound(start, end)
      const leading = arcLeading(members)
      const floor = members.some(m => m.columns.some(c => c.glyphs.some(g => g.lyrics.size)))
        ? fixedCoreLowerBound(start, end) : undefined
      return nativeRowCoreLowerBound(members, measurer, { ...options, width: available - leading,
        x: margin + leading, pageWidth: floor ? undefined : options.width, tupletsByFirst: floor ? undefined : tupletIndex(), margin }, templates, true, floor)
    },
    measureRow(start, end) {
      const measures = plannedFragments.slice(start, end)
      const spacing = rhythmicGapFor(measures)
      const width = Math.max(1, available - arcLeading(measures))
      const minimum = spacingFor(measures).minimumWidth
      let probe: number | undefined
      let measured = false
      return { comfortWidth: spacing.comfortWidth, gap: spacing.gap, visualDensityCost: spacing.visualDensityCost,
        gaps: spacing.gaps, density: minimum / width, available: width,
        endingProbe() {
          if (!measured) {
            measured = true
            const midpoint = scoreEndingProbeWidth(minimum, width)
            if (midpoint !== undefined) probe = rhythmicGapFor(measures, midpoint, spacing.comfortWidth).gap
          }
          return probe
        },
      }
    },
    get pageFloor(){return minimumPages()},
    pageProofFor,
    get fixedPageFloor() { return placedProof ??= pageProofFor(linePlan.ends, rank().totalCost, true) },
    get score() { return 1 / (1 + rank().totalCost) },
    get tierTotalCost() { return rank().totalCost },
    get tierCost() { return rank().spacingCost + rank().overflowCost },
    get horizontalCost() { return rank() },
    systemCount: systems.length, complete: (rowCache, pageLimit, budget, recordRow) => {
  // A rejected trial has already attached relations to its systems. Another
  // tier may retry the same partition. Share immutable measurements only.
  if (attempted) return prepareNativeScoreAtGap(headerDocument, supplied, timings, preparation,
    measurement, fixedRows, undefined, widthCache).complete(rowCache, pageLimit, budget, recordRow)
  attempted = true
  // Preparation and completion can be interleaved across spacing trials.
  // The deferred path must not charge another trial's work to this one.
  stageStarted = timings ? performance.now() : 0
  // Numeric trials only need the placed blocks. A complete interval and
  // exact frame identify rows with no external relation dependency. Volta spans
  // follow the fixed fragment sequence and align only within their own row.
  // The final render always owns and positions a fresh projection.
  const independent = measurement && rowCache?.unifiedSpacing ? rowCache.independent ??= new Map<string, ScorePageBlock>() : undefined
  const keys = independent && systems.map(system => nativeRowIdentity(system.measures) + '@' + system.targetWidth)
  const localRows = keys && independentRelations
  const independentBlocks = keys?.map(key => independent!.get(key))
  if (independentBlocks && rowCache?.headers) {
    const known = independentBlocks
    if (recordRow) known.forEach((block, i) => { if (block) recordRow(i, block, systems[i]!.targetWidth!) })
    if (known.every((block): block is ScorePageBlock => block !== undefined)) {
      return finishLayout([...rowCache.headers, ...known], systems, pageLimit, undefined, budget)
    }
  }
  if (borrowedGlyphs) {
    const started = timings ? performance.now() : 0
    let owned: NativeProjection
    if (measurement) {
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
    incomingArcs = new Map()
    relations = relations.map((relation, index) => {
      const endpoints = preparation.relations![index]!
      const ownedRelation = { ...relation, first: owned.glyphs[endpoints.first]!, last: owned.glyphs[endpoints.last]! }
      if (ownedRelation.kind === 'tie' || ownedRelation.kind === 'slur') {
        const incoming = incomingArcs.get(ownedRelation.last)
        if (incoming) incoming.push(ownedRelation); else incomingArcs.set(ownedRelation.last, [ownedRelation])
      }
      return ownedRelation
    })
    tuplets = undefined
    cacheNativeHorizontal(options, templates)
    borrowedGlyphs = false
    recordPart('deferredGlyphCopyMs', started)
  }
  stageStarted = timings ? performance.now() : 0
  for (const system of systems) for (const measure of system.measures) for (const column of measure.columns)
    for (const glyph of column.glyphs) systemOf.set(glyph, system.index)
  for (const system of systems) if (!localRows || !independentBlocks?.[system.index]) placeSystem(system,rowCache)
  record('horizontalPlacementMs')
  cacheNativeHairpins(systems)
  // For canonical numeric rows with only local arcs or parentheses, the
  // frame already identifies the exact horizontal solution. Keep the full
  // coordinate/context comparison for cross-row attachments and endings.
  const rowKeys = localRows ? keys : nativeRowCacheKeys(systems, relations, systemOf, rowCache)
  const headerBlocks = rowCache?.headers ?? header.blocks.map((block,index) => ({ height: block.height, ink: block.ink,
    atRowGap: (gap: number) => { const resolved = resolvedHeaderAt(gap).blocks[index]!; return {height:resolved.height,ink:resolved.ink} } }))
  if (rowCache) rowCache.headers = headerBlocks

  // Cached rows must go through finishLayout too. A separate fixed-gap
  // probe applies section clearances that elastic pagination does not.
  if (rowCache) rowCache.rows ??= new Map()
  const reused = new Set<NativeSystem>()
  if (rowKeys) for (const system of systems) {
    const snapshot = measurement ? undefined : rowCache!.rows!.get(rowKeys[system.index]!)
    if (measurement ? (localRows && independentBlocks?.[system.index]) || rowCache!.blocks.has(rowKeys[system.index]!) : snapshot) {
      reused.add(system)
      if (!measurement && snapshot) restoreNativeRow(system, snapshot)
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
      systems[index]!.relations.push(relation)
    }
  }
  for(const system of activeSystems){cacheNativeTuplets(system);cacheNativeArcObstacles(system)}
  if (!measurement) for (const system of reused) restoreNativeRowRelations(system, rowCache!.rows!.get(rowKeys![system.index]!)!)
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
  // Inner marks already belong to the measured note and its arc port.
  // Trills, dynamics and expression text clear relations outside that stack.
  for (const system of activeSystems) {
    if(!regionSystems.has(system))continue
    const regions = relationBounds.get(system) ?? []
    const outerMarks = system.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))
      .flatMap(glyph => glyph.marks.filter(name => !nativeInnerMark(name)).map(name => ({ glyph, name })))
      .sort((a, b) => nativeMarkRank(a.name) - nativeMarkRank(b.name))
    // Local marks and tuplet brackets have already entered regions, including
    // a neighboring note's ornament or fingering that overlaps this expression.
    for (const { glyph, name } of outerMarks) {
      const { x, left, right, mark } = nativeOuterMark(name, glyph.x, options.width, margin, measurer,
        (left, right) => Math.max(0, ...regions.filter(r => r.lane === glyph.lane && r.right >= left && r.left <= right)
          .map(r => nativeRegionTop(r, left, right))))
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
  if (activeSystems.some(system => system.volta)) placeNativeVoltas(systems, relationBounds, measurer, options.width, new Set(activeSystems))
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
    if (reused.has(system)) return (localRows ? independentBlocks?.[system.index] : undefined) ?? rowCache!.blocks.get(rowKeys![system.index]!)!
    const block = nativeRowGeometry(system, measurer, margin)
    const first = system.measures[0]!
    block.pageTurnBefore = first.continuation ? first.pageTurn?.inside : first.pageTurn?.before
    if (measurement && rowCache) {
      rowCache.systems ??= new WeakMap()
      rowCache.systems.set(block, { ...system, measures: system.measures.map(measure => ({ ...measure })) })
    }
    if (rowKeys) {
      rowCache!.blocks.set(rowKeys[system.index]!, block)
      // Renderable layouts need glyph snapshots as well as pagination geometry.
      if (!measurement) rowCache!.rows!.set(rowKeys[system.index]!, captureNativeRow(system))
    }
    return block
  }
  const headers = headerBlocks
  const blocks: ScorePageBlock[] = [...headers]
  const sources = [...headers, ...systems.map((system, index) => {
    const make = () => {
      const block = blocks[headers.length + index] = rowBlockFor(system)
      // Open arcs and parentheses use only local endpoints and row edges.
      // Hairpins and tuplets can depend on other rows' actual coordinates.
      if ((recordRow || independent) && system.relations.every(relation =>
        relation.kind === 'slur' || relation.kind === 'tie' || relation.kind === 'inst' ||
        systemOf.get(relation.first) === index && systemOf.get(relation.last) === index)) {
        if (independent && keys) independent.set(keys[index]!, block)
        recordRow?.(index, block, system.targetWidth!)
      }
      return block
    }
    // Numeric trials share resolved rows even when the suffix cannot fit.
    // A renderable trial can still stop constructing ink at a failed prefix.
    return pageLimit !== undefined && !measurement ? make : make()
  })]
  return finishLayout(blocks,systems,pageLimit,sources,budget)
  } }
}

/** Reuse measured rows and ink; only vertical coordinates change. */
export { nativeContinuousPagination, repaginateNativeLayout, reflowNativeContinuousLayout } from './native-layout-pagination.js'
