import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
import type { NativeRenderOptions, NativeRelation } from './native-layout-model.js'
import type { NativeProjection, NativePlacementWorkspace } from './native-model.js'
import type { NativeHeaderPreparation } from './native-header.js'
import type { NativeLyricHeightCache } from './native-lyrics.js'
import type { NativeHorizontalTemplates, nativeHorizontalSpacing, nativeRhythmicSpacing } from './native-horizontal.js'
import type { TextMeasurer, NumberedTextMeasurementCache } from './native-measure.js'
import type { ScoreLineCandidate } from './layout/line-breaking.js'
import type { ScorePageBlock } from './layout/pagination.js'
import { nativeStyle } from './native-style.js'
import type { keyedDisplayPerformance } from './display-performance.js'
import { scoreWidthPolicyState } from './layout/width-candidate-policy.js'

type NativeRelationPlan = Array<Omit<NativeRelation, 'first' | 'last'> & { first: number; last: number }>

/** Captured by deferred candidates, so changing width cannot redirect their caches. */
export class NativeWidthPreparation {
  header: NativeHeaderPreparation = new Map()
  readonly lineGraphs = new Map<string, Map<string, ScoreLineCandidate[][]>>()
  readonly unitGaps = new Map<string, ReturnType<typeof nativeRhythmicSpacing>>()
  readonly fixedRowBounds = new Map<string, ScorePageBlock>()

  constructor(readonly width: number) {}
}

/** Width-independent preparations belong to one immutable document and font variant.
 * Projection snapshots stay unplaced. Mutable placement workspaces are reset before use. */
export class NativeLayoutPreparation {
  semantics?: ScoreSemantics
  expanded?: ReturnType<typeof keyedDisplayPerformance>
  projection?: NativeProjection
  relations?: NativeRelationPlan
  canvas?: CanvasRenderingContext2D
  runtimeMeasurer?: { timings?: Record<string, number>; value: TextMeasurer }
  readonly workspaces = new WeakMap<NativeProjection, NativePlacementWorkspace>()
  readonly lyricHeights: NativeLyricHeightCache = new WeakMap()
  readonly commonHeader: NativeHeaderPreparation = new Map()
  readonly horizontalTemplates = new Map<string, NativeHorizontalTemplates>()
  readonly spacings = new Map<string, ReturnType<typeof nativeHorizontalSpacing>>()
  readonly arcLeading = new Map<string, number>()
  readonly fixedCoreBounds = new Map<string, ScorePageBlock>()
  readonly measuredProjections = new Map<string, NativeProjection>()
  readonly rowMinimums = new Map<string, Map<string, number>>()
  readonly widthCaches = new WeakMap<object, NativeWidthPreparation>()
  widthCache: NativeWidthPreparation

  constructor(width: number) {
    this.widthCache = new NativeWidthPreparation(width)
  }
}

/** One selection/export task. Font revisions, measurer identity and display
 * variants invalidate all preparation. Search-owned keys weakly retain width
 * caches across passes; deferred candidates capture their own width cache. */
export class NativeLayoutTask {
  private readonly scores = new WeakMap<ScoreDocument, Map<string, {
    cache: NumberedTextMeasurementCache; revision: number; measurer?: TextMeasurer
    preparation: NativeLayoutPreparation; headers: Map<string, NativeHeaderPreparation>
  }>>()

  preparationFor(document: ScoreDocument, options: NativeRenderOptions, cache: NumberedTextMeasurementCache): NativeLayoutPreparation {
    let variants = this.scores.get(document)
    if (!variants) { variants = new Map(); this.scores.set(document, variants) }
    const key = JSON.stringify([options.systemCjk ?? false, options.fixedDo ?? false, options.transpose ?? 0, options.tempoScale ?? 1, options.includeBass ?? true, options.minimumLyricGap ?? 0])
    const width = Math.max(nativeStyle.minimumWidth, Math.round(options.width))
    let entry = variants.get(key)
    if (!entry || entry.cache !== cache || entry.revision !== cache.revision || entry.measurer !== options.textMeasurer) {
      entry = { cache, revision: cache.revision, measurer: options.textMeasurer, preparation: new NativeLayoutPreparation(width), headers: new Map() }
      variants.set(key, entry)
    }
    const geometryKey = scoreWidthPolicyState().geometryKey
    if (geometryKey) {
      let prepared = entry.preparation.widthCaches.get(geometryKey)
      if (!prepared) {
        prepared = new NativeWidthPreparation(width)
        entry.preparation.widthCaches.set(geometryKey, prepared)
      }
      entry.preparation.widthCache = prepared
    } else if (entry.preparation.widthCache.width !== width) entry.preparation.widthCache = new NativeWidthPreparation(width)
    const headerKey = JSON.stringify([width, options.pageMargin ?? nativeStyle.defaultPageMargin])
    let header = entry.headers.get(headerKey)
    if (!header) { header = new Map(); entry.headers.set(headerKey, header) }
    entry.preparation.widthCache.header = header
    return entry.preparation
  }
}
