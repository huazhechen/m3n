import type { ScoreDocument } from '@m3n/notation'

/** A content key also distinguishes derived documents, including hidden lyrics. */
export function readerLayoutKey(score: ScoreDocument) {
  return JSON.stringify(score, (_, value) => value instanceof Map ? [...value] : value)
}
