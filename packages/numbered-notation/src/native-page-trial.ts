import type { ScoreRowMetrics } from './layout/tier-breaking.js'
import type { NativeLayout } from './native-layout-model.js'
import type { NativeRowHorizontal, NativeRowSnapshot } from './native-row-cache.js'
import type { ScorePageBlock } from './layout/pagination.js'
import type { ScoreRowGeometryCache } from './layout/row-geometry-cache.js'
import type { NativeMeasure } from './native-model.js'

/** Optional geometry cache for explicit measurement experiments. */
export type NativePageTrialCache = {
  independent?: Map<string, ScorePageBlock>
  horizontal?: Map<string, NativeRowHorizontal>
  rows?: Map<string, NativeRowSnapshot>
  blocks: Map<string, ScorePageBlock>
  headers?: ScorePageBlock[]
  /** Cross-tier matches require complete horizontal geometry and context. */
  equivalentRows?: ScoreRowGeometryCache<string>
  nextEquivalentRowId?: number
  unifiedSpacing?: boolean
}

export type NativeGapTrial = {
  pageProofFor?: (ends: number[], horizontalCost: number) => NativeGapTrial['fixedPageFloor']
  pilotOccupancy?: () => number
  headerRows?: number
  singlePageHeight?: number
  rowLowerBound?: (start: number, end: number) => ScorePageBlock
  measureRow?: (start: number, end: number) => ScoreRowMetrics
  readonly singlePage?: boolean
  expand?: (maximum: () => number, offer: (trial: NativeGapTrial) => void) => void
  readonly neighbors?: readonly NativeGapTrial[]
  readonly partition: readonly (readonly NativeMeasure[])[]
  readonly pageFloor: number
  /** A supplied cost budget may certify a loss and return Infinity. */
  fixedPageFloor: (pageCeiling?: number, maximumCost?: number) => number
  score: number
  tierTotalCost: number
  tierCost: number
  systemCount: number
  complete(cache?: NativePageTrialCache, pageLimit?: number, verticalBudget?: number, recordRow?: (index: number, block: ScorePageBlock) => void): NativeLayout
}
