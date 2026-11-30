import type { ScoreDocument, ScoreEvent, ScoreInterval, ScoreMeasure } from './score-document.js'
import type { ScoreInteraction } from './score-interaction.js'
import type { PlaybackMeasure } from './repeats.js'
import type { ScorePerformance } from '../performance.js'
import { indexSourceRanges, sourceRangesCovering } from './source-range-index.js'

type PitchContext = { resolved: Map<ScoreEvent, string[]>; upperNeighbors: Map<ScoreEvent, string[]> }
/** Explicit preparation for one immutable document. Plain data preserves identity
 * through structuredClone; no global cache retains scores or survives an edit. */
export type ScoreSemantics = {
  document: ScoreDocument
  eventIds?: Map<ScoreEvent, string>
  interaction?: ScoreInteraction
  passes: Map<readonly PlaybackMeasure[], Map<PlaybackMeasure, Set<number>>>
  routes: Map<readonly PlaybackMeasure[], number[]>
  orderedRoutes: Map<readonly PlaybackMeasure[], Map<readonly string[], Array<{ index: number; orderIndex: number }>>>
  pitches: Map<readonly ScoreMeasure[], PitchContext>
  instrumentalEvents?: Set<ScoreEvent>
  unfolded?: ScoreSemantics
  performance?: ScorePerformance
}

export function prepareScoreSemantics(document: ScoreDocument): ScoreSemantics {
  return { document, passes: new Map(), routes: new Map(), orderedRoutes: new Map(), pitches: new Map() }
}

export function assertScoreSemantics(document: ScoreDocument, semantics?: ScoreSemantics) {
  if (semantics && semantics.document !== document) throw new Error('乐谱语义准备结果不能跨文档复用。')
}

/** Instrumental containment is shared by lyric consumers, including nested intervals. */
export function scoreInstrumentalEvents(document: ScoreDocument, semantics?: ScoreSemantics): Set<ScoreEvent> {
  assertScoreSemantics(document, semantics)
  if (semantics?.instrumentalEvents) return semantics.instrumentalEvents
  const intervals = indexSourceRanges(document.intervals.filter((interval): interval is ScoreInterval & { start: number; end: number } =>
    interval.kind === 'inst' && interval.staff === 'melody' && interval.start !== undefined && interval.end !== undefined), interval => interval)
  const result = new Set<ScoreEvent>()
  for (const part of document.parts.values()) for (const measure of part.melody) for (const event of measure.events) {
    if (sourceRangesCovering(intervals, event.sourceStart, event.sourceEnd).length) result.add(event)
  }
  if (semantics) semantics.instrumentalEvents = result
  return result
}
