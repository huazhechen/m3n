import type { ScoreDocument } from '@m3n/notation'
import type { ScoreRenderInput } from './render-score'
import { widthMinimum, widthMaximum, widthSearchStrategy } from '@m3n/numbered-notation/layout'

export type WidthSettings = Omit<ScoreRenderInput, 'scoreDocument'>
export type WidthNotation = 'numbered' | 'staff'
export const validScoreWidth = (width: unknown): width is number => typeof width === 'number' && Number.isInteger(width) && width >= widthMinimum && width <= widthMaximum && (width - widthMinimum) % 6 === 0

/** Generation and runtime must identify the same document and geometry settings. */
export function serializeScoreWidth(score: ScoreDocument, settings: WidthSettings, notation: WidthNotation) {
  return JSON.stringify([widthSearchStrategy, score, {
    notation, fixedDo: settings.fixedDo ?? settings.notationMode === 'fixed',
    transpose: settings.transpose ?? 0, tempoScale: settings.tempoScale ?? 1,
    includeBass: settings.includeBass ?? true, fontScope: settings.fontScope ?? null,
    pageMargin: settings.pageMargin ?? 0, coreGap: settings.coreGap ?? null,
  }], (_key, value: unknown) => value instanceof Map ? { mapEntries: [...value.entries()] } : value)
}
