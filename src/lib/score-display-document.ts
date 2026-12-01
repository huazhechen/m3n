import type { ScoreDocument } from '@m3n/notation'

/** Preserve event identity and the source while removing lyrics before geometry is measured. */
export function scoreDisplayDocument(score: ScoreDocument, showLyrics: boolean): ScoreDocument {
  return showLyrics ? score : { ...score, lyrics: [] }
}
