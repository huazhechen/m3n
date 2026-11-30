import type { ScoreDocument } from '@m3n/notation'
import type { NumberedNotationRenderOptions, ScoreFontScope } from '@m3n/numbered-notation'
import type { NotationMode } from './renderer-settings'
import { widthSearchStrategy } from '@m3n/numbered-notation/layout'

export type WidthSettings = Pick<NumberedNotationRenderOptions,
  'systemCjk' | 'transpose' | 'tempoScale' | 'includeBass' | 'pageMargin' | 'coreGap'> & { fontScope?: ScoreFontScope; notationMode?: NotationMode }
export type WidthNotation = 'numbered' | 'staff'

/** Generation and runtime must identify the same document and geometry settings. */
export function serializeScoreWidth(score: ScoreDocument, settings: WidthSettings, notation: WidthNotation) {
  return JSON.stringify([widthSearchStrategy, score, {
    notation, fixedDo: settings.notationMode === 'fixed',
    transpose: settings.transpose ?? 0, tempoScale: settings.tempoScale ?? 1,
    includeBass: settings.includeBass ?? true, fontScope: settings.fontScope ?? null,
    pageMargin: settings.pageMargin ?? 0, coreGap: settings.coreGap ?? null,
  }], (_key, value: unknown) => value instanceof Map ? { mapEntries: [...value.entries()] } : value)
}
