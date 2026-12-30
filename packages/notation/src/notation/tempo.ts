import { orderedMeasureVisits, playbackMeasureIndexes } from './repeats.js'
import type { ScoreDocument } from './score-document.js'
import type { ScoreSemantics } from './score-semantics.js'

/** Use conventional beat units for engraving; playback tempo remains quarter-based. */
export function displayedTempo(qpm: number, count: number, unit: number) {
  if (count >= 6 && count % 3 === 0 && unit >= 8) {
    const dottedUnit = unit / 2
    const bpm = Math.round(qpm * unit / 12 * 100) / 100
    return { unit: dottedUnit, dots: 1, bpm }
  }
  const bpm = Math.round(qpm * unit / 4 * 100) / 100
  return { unit, dots: 0, bpm }
}

/** Approximate playback tempos for common Italian expression markings. */
export function tempoForExpression(expression: string): number | undefined {
  const text = expression.toLocaleLowerCase().replaceAll('–', '-').replaceAll('—', '-')
  const has = (pattern: RegExp) => pattern.test(text)
  if (has(/\bprestissimo\b/)) return 200
  if (has(/\bpresto\b/)) return 176
  if (has(/\bvivacissimo\b|\bmolto vivace\b|\bvivace assai\b/)) return 160
  if (has(/\bvivace\b|\bvivo\b/)) return 144
  if (has(/\ballegro vivace\b|\ballegro assai\b/)) return 144
  if (has(/\ballegro moderato\b|\ballegro ma non troppo\b/)) return 116
  if (has(/\bmolto allegro\b/)) return 138
  if (has(/\ballegro\b/)) return 126
  if (has(/\ballegretto\b/)) return 112
  if (has(/\bmoderato\b/)) return 100
  if (has(/\bandantino\b/)) return 84
  if (has(/\bandante\b/)) return 76
  if (has(/\badagietto\b/)) return 72
  if (has(/\badagio\b/)) return 66
  if (has(/\blarghetto\b/)) return 60
  if (has(/\blargo\b|\blento\b/)) return 50
  if (has(/\bgrave\b|\blarghissimo\b/)) return 40
  return undefined
}

/** Read the first performed tempo without compiling notes or changing the printed score. */
export function openingPlaybackQpm(score: ScoreDocument, semantics?: ScoreSemantics) {
  for (const { melody } of score.parts.values()) {
    const route = score.order
      ? orderedMeasureVisits(melody, score.order, semantics).map(visit => visit.index)
      : playbackMeasureIndexes(melody, semantics)
    for (const index of route) {
      const measure = melody[index]!
      if (measure.interlude) continue
      const first = measure.events[0]
      if (!first && !measure.multiRest) continue
      if (score.hasTempoDirective ?? score.hasExplicitTempo)
        return first?.tempo ?? measure.multiRestState?.tempo ?? score.tempo
      return tempoForExpression(first?.expression ?? '') ?? score.tempo
    }
  }
  return score.tempo
}
