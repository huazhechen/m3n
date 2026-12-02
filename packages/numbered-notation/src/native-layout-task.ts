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

type NativeRelationPlan = Array<Omit<NativeRelation, 'first' | 'last'> & { first: number; last: number }>
export type NativeLayoutPreparation = { semantics?: ScoreSemantics; workspaces?: WeakMap<NativeProjection, NativePlacementWorkspace>; canvas?:CanvasRenderingContext2D; runtimeMeasurer?:{timings?:Record<string,number>;value:TextMeasurer}; lyricHeights?:NativeLyricHeightCache; projection?: NativeProjection; header: NativeHeaderPreparation; commonHeader?: NativeHeaderPreparation; relations?: NativeRelationPlan
  horizontalTemplates?:Map<string,NativeHorizontalTemplates>; lineGraphs?: Map<string,Map<string,ScoreLineCandidate[][]>>; spacings?: Map<string,ReturnType<typeof nativeHorizontalSpacing>>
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
    const key = JSON.stringify([options.systemCjk ?? false, options.transpose ?? 0, options.tempoScale ?? 1, options.includeBass ?? true])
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
