import type { ScoreSpacingTier } from './layout/policy.js'
import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
import type { NativeLayoutTask } from './native-layout.js'
import type { NativeGlyph, NativeMeasure, NativeProjection } from './native-model.js'
import type { NativeRelationLayout } from './native-relations.js'
import type { NativeInk } from './native-ink.js'
import type { TextMeasurer, NumberedTextMeasurementCache } from './native-measure.js'
import type { prepareScorePagination, ScorePageBlock } from './layout/pagination.js'

export type NativeRenderOptions = {
  semantics?: ScoreSemantics
  naturalSpacing?: boolean
  systemCjk?: boolean
  fixedDo?: boolean
  transpose?: number; tempoScale?: number
  paged: boolean; width: number; measureNumbers?: boolean; includeBass?: boolean; textMeasurer?: TextMeasurer
  textMeasurementCache?: NumberedTextMeasurementCache
  layoutTask?: NativeLayoutTask
  pageMargin?: number; coreGap?: number
  /** Internal soft occupancy target; explicit spacing overrides omit it. */
  lineDensityTarget?: number
  /** Exact audit/control path: false retains only the original tier proposal. */
  neighboringRows?: boolean
  minimumNoteGap?: number; minimumNoteGapFloor?: number
  /** Internal allocation selected for exact placement and replay. */
  balanceAdvance?: boolean
  /** Hard clearance between visible lyric units, in logical score px. */
  minimumLyricGap?: number
  /** Restrict automatic partition proposals without changing final spacing. */
  lineBreakMinimumNoteGap?: number
  /** Complete music/lyric rules compared by the shared pagination score. */
  spacingTiers?: readonly ScoreSpacingTier[]
  equalMeasures?: boolean; wrapWidthRatio?: number
}
export type NativeRelation = { kind: 'tie' | 'slur' | 'cresc' | 'decres' | 'inst' | 'tuplet'; first: NativeGlyph; last: NativeGlyph; label?: string; level: number; openStart?: boolean; openEnd?: boolean }
export type NativeLane = { id: string; y: number; top: number; bottom: number; bodyBottom?: number; lyricBottom?: number; rows: number[] }
export type NativeSystem = { visualDensityCost?: number; fullWidthVisualDensityCost?: number; fullWidthRhythmicGap?: number; fullWidthRhythmicGaps?: readonly number[]; sectionEnding?: boolean; targetWidth?: number; availableWidth?: number; horizontalDensity?: number; unitRhythmicGap?: number; rhythmicGaps?: readonly number[]; index: number; measures: NativeMeasure[]; lanes: NativeLane[]; top: number; bottom: number; page: number; volta: boolean; relations: NativeRelation[]; arcContinuationLeft?: number; decorationLayout?: { lane: string; svg: string; hidden?: boolean; measureNumber?: boolean; ink?: NativeInk[] }[]; relationLayout?: Map<NativeRelation, NativeRelationLayout>; voltas?: { left: number; right: number; ending: string; top: number; svg: string }[] }
export type NativePage = { coreGap?: number; header?: string; index: number; width: number; height: number; systems: NativeSystem[] }
export type NativeLayout = {
  /** Provenance of the chosen partition; final engraving is tier-independent. */
  breakSpacing?: number
  document: ScoreDocument; headerDocument: ScoreDocument; projection: NativeProjection; systems: NativeSystem[]; pages: NativePage[]; relations: NativeRelation[]
  options: NativeRenderOptions; measurer: TextMeasurer; headerHeight: number; margin: number
  verticalCost?: number
  pageTurnCost?: number
  bottomWhitespaceCost?: number
  headerAtGap: (gap: number) => { height:number; blocks: {height:number;svg:string}[] }
  pagination: ReturnType<typeof prepareScorePagination>; verticalBlocks: ScorePageBlock[]; headerBlocks: { height: number; svg: string }[]
}

