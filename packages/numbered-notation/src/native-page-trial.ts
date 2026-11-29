import type { NativeLayout } from './native-layout-model.js'
import type { NativeRowHorizontal, NativeRowSnapshot } from './native-row-cache.js'
import type { ScorePageBlock } from './layout/pagination.js'

/** Optional geometry cache for explicit measurement experiments. */
export type NativePageTrialCache = {
  horizontal?: Map<string, NativeRowHorizontal>
  rows?: Map<string, NativeRowSnapshot>
  blocks: Map<string, ScorePageBlock>
  headers?: ScorePageBlock[]
}

export type NativeGapTrial = {
  canFitPageCeiling?: (ceiling: number) => boolean
  readonly pageFloor: number
  fixedPageFloor: (pageCeiling?: number) => number
  score: number
  tierTotalCost: number
  tierCost: number
  systemCount: number
  complete(cache?: NativePageTrialCache, pageLimit?: number): NativeLayout
}
