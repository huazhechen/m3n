import { compileScorePerformance, scoreEventIds, type ScoreDocument } from '@m3n/notation'
import { harmonicaLayout, type HarmonicaAction } from './harmonica-scales'
import { nearestKeyTranspose } from './transpose-key'

export type PieceDifficulty = { score: number; octaveOffset: number; outOfRange: number; notes: number; movement: number; peakPhrase: number; peakPassage: number }
const layout = harmonicaLayout('standard')
const playable = new Set(layout.map(action => action.midi))
const lowestPitch = Math.min(...playable)

// Slide one transition at a time. Never join runs across a rest or let a
// single transition in a short run stand in for a whole difficult passage.
function peakMean(runs: number[][], width: number, mean: number) {
  let peak = mean
  for (const edges of runs) {
    let sum = Math.max(0, width - edges.length) * mean
    for (let i = 0; i < edges.length; i++) {
      sum += edges[i]!
      if (i >= width) sum -= edges[i - width]!
      if (i + 1 >= Math.min(width, edges.length)) peak = Math.max(peak, sum / width)
    }
  }
  return peak
}

/** Evaluate the written performance itinerary on a standard C chromatic harmonica. */
export function evaluateHarmonicaPiece(document: ScoreDocument): Array<PieceDifficulty | undefined> {
  let performance
  try { performance = compileScorePerformance(document) } catch { return Array(12).fill(undefined) }
  const melody = performance.notes.filter(note => note.channel === 0).sort((a, b) => a.start - b.start || b.pitch - a.pitch)
    .filter((note, index, all) => index === 0 || Math.abs(note.start - all[index - 1]!.start) > 1e-7)
  if (!melody.length) return Array(12).fill(undefined)
  const melodyLow = melody.reduce((low, note) => Math.min(low, note.pitch), Infinity)
  const tempos = [...performance.tempos].sort((a, b) => a.beat - b.beat)
  const secondsBetween = (from: number, to: number) => {
    let qpm = document.tempo, beat = from, seconds = 0
    for (const tempo of tempos) {
      if (tempo.beat <= from) { qpm = tempo.qpm; continue }
      if (tempo.beat >= to) break
      seconds += (tempo.beat - beat) * 60 / qpm
      beat = tempo.beat; qpm = tempo.qpm
    }
    return seconds + (to - beat) * 60 / qpm
  }
  const events = new Map([...scoreEventIds(document)].map(([event, id]) => [id, event]))
  const elements = performance.elements.filter(element => element.voice.endsWith(':melody')).sort((a, b) => a.start - b.start)
  const slurs = document.intervals.filter(interval => interval.kind === 'lg' && interval.staff === 'melody' && interval.start !== undefined && interval.end !== undefined)
  let elementIndex = 0
  const annotated = melody.map(note => {
    while (elementIndex + 1 < elements.length && elements[elementIndex + 1]!.start <= note.start + 1e-7) elementIndex++
    const element = elements[elementIndex]
    const event = element && element.start <= note.start + 1e-7 && element.end > note.start + 1e-7 ? events.get(element.xmlId) : undefined
    const groups = event ? slurs.filter(interval => event.sourceStart >= interval.start! && event.sourceStart < interval.end!).map(interval => `s${interval.id}`) : []
    if (event && element?.tupletSlot !== undefined) for (const [index, [from, to]] of (event.tupletSlurs ?? []).entries()) {
      if (element.tupletSlot >= from && element.tupletSlot <= to) groups.push(`t${element.xmlId}:${index}`)
    }
    return { ...note, groups, sourceStart: event?.sourceStart, slot: element?.tupletSlot }
  })
  type Note = typeof annotated[number]
  const phrases: Note[][] = []
  let phrase: Note[] = []
  for (const note of annotated) {
    const previous = phrase.at(-1)
    if (previous && note.start - previous.end > .25) { phrases.push(phrase); phrase = [] }
    phrase.push(note)
  }
  if (phrase.length) phrases.push(phrase)

  return Array.from({ length: 12 }, (_, target) => {
    // Keep accompaniment near its original pitch. Fit the entire melody as one
    // unit at the lowest octave above the floor of the chromatic layout.
    const playbackShift = nearestKeyTranspose(document.key, target)
    const octaveOffset = Math.ceil((lowestPitch - melodyLow - playbackShift) / 12) || 0
    const shift = playbackShift + 12 * octaveOffset
    const outOfRange = melody.filter(note => !playable.has(note.pitch + shift)).length
    if (outOfRange) return { score: Infinity, octaveOffset, outOfRange, notes: melody.length, movement: 0, peakPhrase: 0, peakPassage: 0 }
    let movement = 0, transitions = 0
    const runs: number[][] = []
    for (const notes of phrases) {
      type State = { action: HarmonicaAction; run: number; cost: number; previous?: State; edge: number }
      let states: State[] = layout.filter(action => action.midi === notes[0]!.pitch + shift).map(action => ({ action, run: 0, cost: 0, edge: 0 }))
      for (let index = 1; index < notes.length; index++) {
        const current = notes[index]!, previous = notes[index - 1]!
        const seconds = secondsBetween(previous.start, current.start)
        const speed = Math.min(8, Math.max(1, (.25 / Math.max(seconds, .001)) ** 2))
        const forward = previous.sourceStart !== undefined && current.sourceStart !== undefined &&
          (current.sourceStart > previous.sourceStart || current.sourceStart === previous.sourceStart && (current.slot ?? 0) > (previous.slot ?? 0))
        const legato = forward && current.groups.some(group => previous.groups.includes(group))
        const next = new Map<string, State>()
        for (const state of states) for (const action of layout.filter(value => value.midi === current.pitch + shift)) {
          const changed = state.action.breath !== action.breath
          const run = changed ? Math.min(8, state.run + 1) : 0
          const mechanical = (state.action.hole - action.hole) ** 2 + Number(state.action.pressed !== action.pressed)
          // Fast detached notes can use the breath change as the attack. Slurs retain a smoothness cost.
          const breath = changed ? legato ? 6 * Math.sqrt(speed) : 6 * Math.min(1, Math.max(.25, seconds / .25)) : 0
          // Sustained alternation adds a separate, bounded fatigue cost after three switches.
          const fatigue = Math.max(0, run - 3) * .5
          const edge = mechanical * speed + breath + fatigue
          const candidate: State = { action, run, edge, cost: state.cost + edge, previous: state }
          const key = `${action.hole}-${action.breath}-${action.pressed}-${run}`
          const best = next.get(key)
          if (!best || candidate.cost < best.cost) next.set(key, candidate)
        }
        states = [...next.values()]
      }
      let best: State | undefined = states.sort((a, b) => a.cost - b.cost)[0]
      if (!best) continue
      movement += best.cost
      transitions += notes.length - 1
      const edges: number[] = []
      while (best?.previous) { edges.push(best.edge); best = best.previous }
      runs.push(edges.reverse())
    }
    movement = transitions ? movement / transitions : 0
    const peakPhrase = peakMean(runs, 8, movement)
    const peakPassage = peakMean(runs, 32, movement)
    const score = movement * .3 + peakPhrase * .3 + peakPassage * .4
    return { score, octaveOffset, outOfRange, notes: melody.length, movement, peakPhrase, peakPassage }
  })
}

export function pieceRecommendationColor(value: PieceDifficulty, shift: number, easiest: number) {
  if (value.outOfRange || !Number.isFinite(easiest)) return '#dedede'
  // Compare keys within this piece. A one-point floor keeps near-zero scores stable.
  const difficulty = (value.score - easiest) / Math.max(1, easiest * .5)
  // Double the marginal cost per semitone. Four semitones alone reach yellow.
  const distance = (2 ** Math.abs(shift) - 1) * (shift > 0 ? .042 : .035)
  const score = Math.min(1, Math.max(0, difficulty + distance))
  return `hsl(${120 * (1 - score)} 65% 78%)`
}
