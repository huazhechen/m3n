import { assertScoreSemantics, type ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreDocument, ScoreEvent } from './notation/score-document.js'

/** Shared event identity for numbered notation, source mapping and playback. */
export function scoreEventIds(document: ScoreDocument, semantics?: ScoreSemantics): Map<ScoreEvent, string> {
  assertScoreSemantics(document, semantics)
  if (semantics?.eventIds) return semantics.eventIds
  const ids = new Map<ScoreEvent, string>()
  const hasBass = [...document.parts.values()].some((part) => part.bass.some((measure) => measure.events.length > 0))
  let ordinal = 0
  for (const part of document.parts.values()) {
    const count = Math.max(part.melody.length, hasBass ? part.bass.length : 0)
    for (let index = 0; index < count; index += 1) {
      for (const event of part.melody[index]?.events ?? []) ids.set(event, event.playbackId ?? `m3n-e-${++ordinal}`)
      for (const event of hasBass ? part.bass[index]?.events ?? [] : []) ids.set(event, event.playbackId ?? `m3n-e-${++ordinal}`)
    }
  }
  if (semantics) semantics.eventIds = ids
  return ids
}
