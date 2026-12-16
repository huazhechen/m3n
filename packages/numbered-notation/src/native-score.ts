import { scoreVerticalSpacing, type ScoreSpacingTier } from './layout/policy.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { nativeLayoutQuality } from './native-quality.js'
import { nativeSvgNumber } from './native-svg-number.js'
import { A4_CONTENT_ASPECT_RATIO, validateScoreDocument, type ScoreDocument } from '@m3n/notation'
import { layoutNativeScore, materializeNativeMeasurement, measureNativeLayout, prepareNativeMeasurement, nativeContinuousPagination, repaginateNativeLayout, type NativeRenderOptions } from './native-layout.js'
import { renderNativePages } from './native-svg.js'
import { fitSharedScorePage } from './layout/pagination.js'
import { nativeHeaderGap } from './native-style.js'
import type { NativeDiagnostic } from './native-model.js'

function renderNumberedResult(document: ScoreDocument, layout: ReturnType<typeof layoutNativeScore>) {
  const diagnostics: NativeDiagnostic[] = [...layout.projection.diagnostics, ...validateScoreDocument(document)
    .filter(diagnostic => diagnostic.code.startsWith('M3N_METER_'))
    .map(diagnostic => ({ code: 'W_METER_MISMATCH', message: diagnostic.message, severity: 'warning' as const }))]
  return { pages: renderNativePages(layout), diagnostics, width: layout.options.width, systemCount: layout.systems.length }
}

/** Native music engraving, with ScoreDocument as its only musical input. */
export class NativeNumberedNotationScore {
  diagnostics: NativeDiagnostic[] = []
  private constructor(private readonly document: ScoreDocument) {}
  static create(document: ScoreDocument) { return new NativeNumberedNotationScore(document) }
  pageCount(options: NativeRenderOptions): number {
    return layoutNativeScore(this.document, options).pages.length
  }
  render(options: NativeRenderOptions): string[] {
    return this.renderResult(options).pages
  }
  renderResult(options: NativeRenderOptions) {
    const result = renderNumberedResult(this.document, layoutNativeScore(this.document, options))
    this.diagnostics = result.diagnostics
    return result
  }
}

/** Compact layout metrics for choosing among equally short page-width candidates. */
export function numberedLayoutQuality(document: ScoreDocument, options: NativeRenderOptions) {
  return nativeLayoutQuality(layoutNativeScore(document, { ...options, paged: true }))
}


export type { NativeRenderOptions as NumberedNotationRenderOptions } from './native-layout.js'

/** Portable winning decisions and scalar metadata; no glyph arenas, task or font cache. */
export type NumberedLayoutPlan = Pick<ReturnType<typeof measureNativeLayout>, 'selection' | 'quality' | 'pageCount' | 'systemCount' | 'width'>

/** Per-export measured rows, reused for metadata and final SVG generation. */
export class PreparedNumberedNotationScore {
  private placedLayout?: ReturnType<typeof layoutNativeScore>
  private readonly selectedPlan?: NumberedLayoutPlan
  private readonly measurement?: ReturnType<typeof measureNativeLayout>
  private readonly document: ScoreDocument
  private readonly options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>
  private get layout() {
    return this.placedLayout ??= (this.measurement ?? this.selectedPlan)
      ? materializeNativeMeasurement(this.document, { ...this.options, paged: true }, (this.measurement ?? this.selectedPlan)!)
      : layoutNativeScore(this.document, { ...this.options, paged: true })
  }
  /** Width selection may retain this handle without retaining mutable arena
   * glyphs. Rendering materializes one independently owned layout on demand. */
  static measure(document: ScoreDocument, options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>, timings?: Record<string, number>) {
    return new PreparedNumberedNotationScore(document, options, timings, true)
  }
  /** Export packing retains at most one detached winner per score. */
  detachPlan(): NumberedLayoutPlan | undefined {
    const result = this.measurement ?? this.selectedPlan
    return result ? { selection: result.selection, quality: result.quality, pageCount: result.pageCount, systemCount: result.systemCount, width: result.width } : undefined
  }
  static fromPlan(document: ScoreDocument, options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>, plan: NumberedLayoutPlan) {
    if (options.width !== plan.width) throw new Error('排版计划的版宽不匹配。')
    const prepared = new PreparedNumberedNotationScore(document, options, undefined, false, undefined, plan)
    void prepared.layout
    return prepared
  }
  static prepareMeasurement(document: ScoreDocument, options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>, timings?: Record<string, number>) {
    const prepared = prepareNativeMeasurement(document, { ...options, paged: true }, timings)
    return { lowerBound: prepared.lowerBound, horizontalLowerBound: prepared.horizontalLowerBound, pilotOccupancy: prepared.pilotOccupancy, rowCount: prepared.rowCount, dispose: prepared.dispose,
      complete: () => new PreparedNumberedNotationScore(document, options, timings, true, prepared.complete()) }
  }
  readonly pageCount: number
  readonly systemCount: number
  readonly quality: ReturnType<typeof numberedLayoutQuality>
  readonly width: number
  readonly minimumCoreGap: number
  constructor(document: ScoreDocument, options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>, timings?: Record<string, number>, measurementOnly = false, preparedMeasurement?: ReturnType<typeof measureNativeLayout>, selectedPlan?: NumberedLayoutPlan) {
    this.document = document; this.options = { ...options }
    if (selectedPlan) {
      this.selectedPlan = selectedPlan
      this.pageCount = selectedPlan.pageCount; this.systemCount = selectedPlan.systemCount; this.quality = selectedPlan.quality; this.width = selectedPlan.width
      this.minimumCoreGap = scoreVerticalSpacing().minimum
      return
    }
    if (measurementOnly) {
      const result = this.measurement = preparedMeasurement ?? measureNativeLayout(document, { ...options, paged: true }, timings)
      this.pageCount = result.pageCount; this.systemCount = result.systemCount; this.quality = result.quality; this.width = result.width
      this.minimumCoreGap = scoreVerticalSpacing().minimum
      return
    }
    this.placedLayout = layoutNativeScore(document, { ...options, paged: true }, timings)
    this.pageCount = this.layout.pages.length
    this.systemCount = this.layout.systems.length
    this.quality = nativeLayoutQuality(this.layout)
    this.width = this.layout.options.width
    this.minimumCoreGap = scoreVerticalSpacing().minimum
  }
  /** Scalar winning rule; numeric width searches must not materialize SVG geometry. */
  get spacingTier(): ScoreSpacingTier {
    const selected = (this.measurement ?? this.selectedPlan)?.selection
    return {
      noteGap: selected?.breakSpacing ?? this.placedLayout?.breakSpacing ?? selected?.minimumNoteGap
        ?? this.options.minimumNoteGap ?? scoreLayoutConfig.numbered.minimumNoteGap,
      lyricGap: selected?.minimumLyricGap ?? this.placedLayout?.options.minimumLyricGap ?? this.options.minimumLyricGap ?? 0,
    }
  }
  /** Detached logical geometry for cross-notation density diagnostics. */
  layoutInfo() {
    const blocks = this.layout.verticalBlocks.slice(this.layout.headerBlocks.length)
    const events = new Set(this.layout.projection.glyphs.map(glyph => glyph.id.replace(/-(?:sustain|rest)\d+$/, '')))
    return { displayedEvents: events.size, hasBass: this.layout.projection.hasBass, spacing: this.layout.breakSpacing ?? this.layout.options.minimumNoteGap,
      measureRows: this.layout.systems.map(system => system.measures.map(measure => measure.id)),
      lines: blocks.map((block, index) => ({ core: block.core ? { ...block.core } : undefined,
        comfortWidth: this.layout.systems[index]?.comfortWidth, availableWidth: this.layout.systems[index]?.availableWidth,
        unitRhythmicGap: this.layout.systems[index]?.unitRhythmicGap,
        visualDensityCost: this.layout.systems[index]?.visualDensityCost,
        fullWidthVisualDensityCost: this.layout.systems[index]?.fullWidthVisualDensityCost,
        fullWidthRhythmicGap: this.layout.systems[index]?.fullWidthRhythmicGap ?? this.layout.systems[index]?.unitRhythmicGap,
        fullWidthRhythmicGaps: [...(this.layout.systems[index]?.fullWidthRhythmicGaps ?? this.layout.systems[index]?.rhythmicGaps ?? [])],
        rhythmicGaps: [...(this.layout.systems[index]?.rhythmicGaps ?? [])],
        inkHeight: block.height, lyricGapScale: block.coreGapScale ?? 1 })) }
  }
  continuousHeight(coreGap = this.minimumCoreGap) {
    const heights = this.measurement
      ? this.measurement.pagination({ pageHeight: Infinity, margin: this.measurement.margin, gap: coreGap, vertical: scoreVerticalSpacing(), headerGap: nativeHeaderGap(coreGap), headerGapRatio: 2 / 3 }).heights
      : nativeContinuousPagination(this.layout, coreGap).heights
    return Math.ceil(nativeSvgNumber(heights[0] ?? 0))
  }
  renderResult(paged: boolean, coreGap?: number) {
    const gap = paged ? coreGap : coreGap ?? this.minimumCoreGap
    if (this.layout.options.paged !== paged || this.layout.options.coreGap !== gap) repaginateNativeLayout(this.layout, paged, gap)
    return renderNumberedResult(this.document, this.layout)
  }
  renderPaged(coreGap?: number) {
    if (!this.layout.options.paged || this.layout.options.coreGap !== coreGap) repaginateNativeLayout(this.layout, true, coreGap)
    return renderNativePages(this.layout)
  }
  renderContinuous(coreGap = this.minimumCoreGap) {
    repaginateNativeLayout(this.layout, false, coreGap)
    return renderNativePages(this.layout)
  }
}

/** Shared-page fitting is common to both notation adapters. */
export function renderSharedPreparedNumberedNotationScores(scores: readonly PreparedNumberedNotationScore[]) {
  if (scores.length < 2) throw new Error('A shared page needs at least two scores')
  const width = scores[0]!.width
  if (scores.some(score => score.width !== width)) throw new Error('合页曲目必须使用相同版宽。')
  const spacing = scoreVerticalSpacing()
  const fitted = fitSharedScorePage(scores.map(score=>gap=>score.continuousHeight(gap)),Math.floor(width*A4_CONTENT_ASPECT_RATIO),spacing)
  return {...fitted,markup:scores.map(score=>score.renderContinuous(fitted.coreGap)[0]!)}
}

/** Whole scores share a logical width and a single page-wide N. */
export function renderSharedNumberedNotationScores(documents: readonly ScoreDocument[], options: Omit<NativeRenderOptions, 'paged' | 'coreGap'>) {
  return renderSharedPreparedNumberedNotationScores(documents.map(document=>new PreparedNumberedNotationScore(document,options)))
}
