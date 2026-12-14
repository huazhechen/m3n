import { compileScorePerformance, type ScoreDocument } from '@m3n/notation'
import { harmonicaLayout, optimizeHarmonicaPhrase } from './harmonica-scales'
import { nearestKeyTranspose } from './transpose-key'

export type PieceDifficulty = { score: number; outOfRange: number; notes: number; movement: number; pressed: number; bottleneck: number }
const playable = new Set(harmonicaLayout('standard').map(action => action.midi))

/** Evaluate the written performance itinerary on a standard C chromatic harmonica. */
export function evaluateHarmonicaPiece(document: ScoreDocument): Array<PieceDifficulty | undefined> {
  let performance
  try { performance = compileScorePerformance(document) } catch { return Array(12).fill(undefined) }
  const melody = performance.notes.filter(note => note.channel === 0).sort((a, b) => a.start - b.start || b.pitch - a.pitch)
    .filter((note, index, all) => index === 0 || Math.abs(note.start - all[index - 1]!.start) > 1e-7)
  if (!melody.length) return Array(12).fill(undefined)
  return Array.from({ length: 12 }, (_, target) => {
    const shift = nearestKeyTranspose(document.key, target)
    const outOfRange = melody.filter(note => !playable.has(note.pitch + shift)).length
    if (outOfRange) return { score: Infinity, outOfRange, notes: melody.length, movement: 0, pressed: 0, bottleneck: 0 }
    // Divide at rests and into short windows so localized difficult passages remain visible.
    const windows: typeof melody[] = []
    let window: typeof melody = []
    for (const note of melody) {
      const previous = window.at(-1)
      if (previous && (window.length >= 8 || note.start - previous.end > .25)) { windows.push(window); window = [] }
      window.push(note)
    }
    if (window.length) windows.push(window)
    let movement = 0, transitions = 0, pressed = 0
    const burdens: number[] = []
    for (const notes of windows) {
      const result = optimizeHarmonicaPhrase(notes.map(note => note.pitch + shift), 'standard')
      movement += result.total
      transitions += Math.max(0, notes.length - 1)
      pressed += result.actions.filter(action => action.pressed).length
      if (notes.length > 1) burdens.push(result.total / (notes.length - 1))
    }
    movement = transitions ? movement / transitions : 0
    pressed /= melody.length
    burdens.sort((a, b) => a - b)
    const bottleneck = burdens.length ? burdens[Math.floor((burdens.length - 1) * .9)]! : 0
    // The 90th percentile highlights recurring demanding phrases without one outlier dominating.
    const score = movement * .55 + bottleneck * .35 + pressed * 2 * .1
    return { score, outOfRange, notes: melody.length, movement, pressed, bottleneck }
  })
}

export function pieceRecommendationColor(value: PieceDifficulty, distance: number) {
  if (value.outOfRange) return '#dedede'
  const score = Math.min(1, Math.max(0, value.score / 12 * .85 + distance / 6 * .15))
  return `hsl(${120 * (1 - score)} 65% 78%)`
}

export function pieceDistance(target: number, selectedKey: number) {
  const delta = (target - selectedKey + 12) % 12
  return Math.min(delta, 12 - delta)
}
