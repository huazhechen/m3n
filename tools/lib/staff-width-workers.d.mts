import type { ScoreDocument } from '@m3n/notation'
import type { ScoreFontResource } from '@m3n/numbered-notation/fonts'
import type { WidthMeasurement, selectBestWidth } from '../scorebook-width.mjs'
export function prepareStaffWidthWorkers(score: ScoreDocument, settings?: { systemCjk?: boolean; fontScope?: 'library' | 'works' | 'examples' }): Promise<void>
export function warmStaffWidthWorkers(resources: readonly (ScoreFontResource & { data: Uint8Array })[]): Promise<void>
export function searchStaffWidthWithWorkers(score: ScoreDocument, settings?: { systemCjk?: boolean; fontScope?: 'library' | 'works' | 'examples'; transpose?: number; includeBass?: boolean; tempoScale?: number; measureNumbers?: boolean; pageMargin?: number; coreGap?: number }, options?: { signal?: AbortSignal; prune?: boolean; onCandidate?: (candidate: WidthMeasurement) => void }): Promise<Awaited<ReturnType<typeof selectBestWidth>> | undefined>
