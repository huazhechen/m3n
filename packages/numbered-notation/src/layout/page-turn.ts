import { playbackMeasureIndexes, type ScoreMeasure, type ScoreSemantics } from '@m3n/notation'
import { scoreLayoutConfig } from '../score-layout-config.js'

const weights = scoreLayoutConfig.costWeights.pageTurn

// Time between attacks in seconds. A chord is one attack, a tuplet has
// several. Resting at either edge leaves time to look at the other page.
function urgency(measure: ScoreMeasure | undefined, end: boolean, tempo: number) {
  const event = end ? measure?.events.at(-1) : measure?.events[0]
  if (!event || event.kind === 'rest') return 0
  const group = event.kind === 'tuplet'
  if (group && event.pitches.at(end ? -1 : 0) === '0') return 0
  const seconds = 60 * event.beats / ((event.tempo ?? tempo) * (group ? event.pitches.length : 1))
  // Full pressure at eight attacks per second, none at two or slower.
  return Math.max(0, Math.min(1, (.5 - seconds) / .375))
}

/** Indexed by the written measure opening the new page. Backward jumps
 * mark only the boundaries actually crossed, including alternate endings. */
export function scorePageTurns(melody: readonly ScoreMeasure[], bass: readonly ScoreMeasure[], tempo: number, semantics?: ScoreSemantics) {
  const route = playbackMeasureIndexes(melody, semantics)
  const changes = new Int32Array(melody.length + 1)
  const starts = new Set<number>()
  for (let i = 1; i < route.length; i++) {
    const from = route[i - 1]!, to = route[i]!
    if (from >= to) {
      starts.add(to)
      changes[to + 1]!++
      changes[from + 1]!--
    }
  }
  let crossing = 0
  return melody.map((measure, i) => {
    crossing += changes[i]!
    const edge = (index: number, end: boolean) => Math.max(
      urgency(melody[index], end, tempo), urgency(bass[index], end, tempo))
    const section = !i || measure.events[0]?.sectionLabel || measure.sectionName !== melody[i - 1]?.sectionName
    const motion = section ? 0 : edge(i - 1, true) * edge(i, false)
    return { before: (crossing ? weights.repeat : 0) + weights.motion * motion,
      // A forced continuation is inside the bar, never a section entry.
      inside: (crossing || starts.has(i) ? weights.repeat : 0) + weights.motion }
  })
}
