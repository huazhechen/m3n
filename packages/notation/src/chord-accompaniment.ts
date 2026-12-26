import { m3nChord } from './m3n-harmony.js'
import { parseKey } from './notation/m3n-primitives.js'
import { resolveScorePitches } from './notation/score-rules.js'
import { unfoldScorePerformance } from './notation/performance-order.js'
import type { ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreDocument, ScoreEvent, ScoreMeasure } from './notation/score-document.js'
import type { PerformanceNote } from './performance.js'

type HarmonyChord = { root: number; intervals: number[]; degree?: number; quality: string; none?: boolean }
type MelodyTone = { pitchClass: number; start: number; duration: number }
type HarmonyMeasure = { start: number; end: number; key: string; tones: MelodyTone[]; chord?: HarmonyChord; scoreStart?: number; scoreEnd?: number }

const natural: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const accidental: Record<string, number> = { '': 0, n: 0, s: 1, ss: 2, x: 2, f: -1, ff: -2 }
const pitchClass = (letter: string, alteration = '') => ((natural[letter.toLowerCase()] ?? 0) + (accidental[alteration] ?? 0) + 12) % 12

function midi(value: string) {
  const [letter, octave, alter = ''] = value.split(':')
  return 12 * (Number(octave) + 1) + (natural[letter!] ?? 0) + (accidental[alter] ?? 0)
}

function scaleFor(key: string) {
  const mode = parseKey(key).mode
  const scales: Record<string, number[]> = {
    m: [0, 2, 3, 5, 7, 8, 10], dor: [0, 2, 3, 5, 7, 9, 10],
    phr: [0, 1, 3, 5, 7, 8, 10], lyd: [0, 2, 4, 6, 7, 9, 11],
    mix: [0, 2, 4, 5, 7, 9, 10], loc: [0, 1, 3, 5, 6, 8, 10],
  }
  return scales[mode] ?? [0, 2, 4, 5, 7, 9, 11]
}

function chordQuality(quality: string) {
  const lower = quality.toLowerCase()
  const intervals = lower.startsWith('dim') ? [0, 3, 6]
    : lower.startsWith('aug') ? [0, 4, 8]
      : lower.startsWith('sus2') ? [0, 2, 7]
        : lower.startsWith('sus4') ? [0, 5, 7]
          : lower.startsWith('m') && !lower.startsWith('maj') ? [0, 3, 7] : [0, 4, 7]
  if (/maj(?:7|9)/i.test(quality)) intervals.push(11)
  else if (/[79]|1[0-3]/.test(quality)) intervals.push(10)
  return intervals
}

function explicitChord(raw: string, key: string): HarmonyChord | undefined {
  const symbol = m3nChord(raw, key)?.symbol
  if (!symbol) return undefined
  if (symbol === 'N.C.') return { root: 0, intervals: [], quality: 'none', none: true }
  const match = /^([A-G])([#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(symbol)
  if (!match) return undefined
  const root = pitchClass(match[1]!, match[2] === '#' ? 's' : match[2] === 'b' ? 'f' : '')
  return { root, intervals: chordQuality(match[3] ?? ''), quality: match[3] ?? '' }
}

function candidates(key: string): HarmonyChord[] {
  const { tonic } = parseKey(key), root = pitchClass(tonic[0]!, tonic.slice(1) === '#' ? 's' : tonic.slice(1) === 'b' ? 'f' : '')
  const scale = scaleFor(key)
  const chords = scale.map((degree, index) => {
    const third = (scale[(index + 2) % 7]! + ((index + 2 >= 7) ? 12 : 0)) - degree
    const fifth = (scale[(index + 4) % 7]! + ((index + 4 >= 7) ? 12 : 0)) - degree
    return { root: (root + degree) % 12, intervals: [0, third, fifth], quality: 'triad', degree: index + 1 }
  })
  const dominant = chords[4]!
  chords.push({ ...dominant, intervals: [...dominant.intervals, 10], quality: '7' })
  if (parseKey(key).mode === 'm') chords.push({ ...dominant, intervals: [0, 4, 7], quality: 'majorV' })
  return chords
}

function measureLength(measure: ScoreMeasure | undefined, count: number, unit: number) {
  if (!measure) return 0
  if (measure.interlude) return 0
  const events = measure.events.reduce((sum, event) => sum + event.beats, 0)
  return Math.max(events, (measure.multiRest ?? 0) * count * 4 / unit)
}

function resolvedPitch(event: ScoreEvent, resolved: Map<ScoreEvent, string[]>, slot: number) {
  const value = resolved.get(event)?.[slot]
  return value ? midi(value) : undefined
}

function localScore(chord: HarmonyChord, tones: MelodyTone[], measureStart: number, measureLength: number) {
  if (chord.none) return tones.length ? -tones.length * .15 : 0
  let score = 0, weight = 0
  for (const tone of tones) {
    const position = tone.start - measureStart
    const beat = Math.max(1, Math.round(measureLength))
    const half = beat / 2
    const strong = position < .001 || (Math.abs(position - half) < .001 && beat >= 4)
    const noteWeight = (.55 + Math.sqrt(Math.max(0, tone.duration))) * (strong ? 1.45 : 1)
    const interval = (tone.pitchClass - chord.root + 12) % 12
    const toneValue = interval === 0 ? 2 : interval === chord.intervals[1] ? 1.55
      : interval === chord.intervals[2] ? 1.2 : chord.intervals.includes(interval) ? .9 : strong ? -.95 : -.35
    score += toneValue * noteWeight
    weight += noteWeight
  }
  return weight ? score / weight : 0
}

function transitionScore(previous: HarmonyChord, current: HarmonyChord) {
  if (previous.none || current.none) return previous.none === current.none ? .3 : -.4
  let score = previous.root === current.root && previous.intervals.join(',') === current.intervals.join(',') ? .8 : -.25
  const movement = (current.root - previous.root + 12) % 12
  if (movement === 5 || movement === 7) score += .55
  if (previous.degree === 2 && current.degree === 5) score += 1.1
  if (previous.degree === 4 && current.degree === 5) score += .85
  if (previous.degree === 5 && current.degree === 1) score += 2.2
  if (previous.degree === 1 && current.degree === 4) score += .45
  if (previous.degree === 5 && current.degree === 1 && previous.root !== current.root) score += .6
  return score
}

function infer(measures: HarmonyMeasure[]) {
  if (measures.length === 0) return []
  const choices = measures.map(measure => measure.chord ? [measure.chord] : candidates(measure.key))
  const scores: number[][] = [], previous: number[][] = []
  for (const [index, measure] of measures.entries()) {
    const row = choices[index]!.map(chord => localScore(chord, measure.tones, measure.scoreStart ?? measure.start, (measure.scoreEnd ?? measure.end) - (measure.scoreStart ?? measure.start)))
    if (!index) { scores.push(row); previous.push(row.map(() => -1)); continue }
    previous.push([])
    const next = row.map((emission, currentIndex) => {
      let best = -Infinity, bestIndex = -1
      for (let priorIndex = 0; priorIndex < choices[index - 1]!.length; priorIndex++) {
        const value = scores[index - 1]![priorIndex]! + transitionScore(choices[index - 1]![priorIndex]!, choices[index]![currentIndex]!) + emission
        if (value > best) { best = value; bestIndex = priorIndex }
      }
      previous[index]!.push(bestIndex)
      return best
    })
    scores.push(next)
  }
  let state = scores.at(-1)!.indexOf(Math.max(...scores.at(-1)!))
  const result = Array<number>(measures.length)
  for (let index = measures.length - 1; index >= 0; index--) {
    result[index] = state
    state = previous[index]![state] ?? -1
  }
  return result.map((state, index) => choices[index]![state]!)
}

function accompanimentForChord(chord: HarmonyChord, start: number, end: number) {
  if (chord.none || end <= start) return []
  const length = end - start
  const pulses = Math.max(1, Math.ceil(length - 1e-7))
  const notes: PerformanceNote[] = []
  const push = (beat: number, pitch: number, channel: number, velocity: number) => {
    const duration = Math.min(.84, end - beat)
    if (duration > .05) notes.push({ start: beat, end: beat + duration, pitch, channel, velocity })
  }
  for (let pulse = 0; pulse < pulses; pulse++) {
    const beat = start + pulse
    if (beat >= end - 1e-7) break
    if (pulse % 2 === 0) {
      const interval = pulse % 4 === 2 ? 7 : 0
      push(beat, 36 + (chord.root + interval) % 12, 2, 48)
    } else {
      const tones = new Set(chord.intervals.map(interval => 48 + (chord.root + interval) % 12))
      for (const pitch of [...tones].sort((a, b) => a - b)) push(beat, pitch, 3, 42)
    }
  }
  return notes
}

/** Infer a key-aware, phrase-contextual chord path and render a restrained low accompaniment. */
export function compileChordAccompaniment(document: ScoreDocument, semantics?: ScoreSemantics): PerformanceNote[] {
  const unfolded = unfoldScorePerformance(document, semantics)
  const unfoldedSemantics = semantics?.unfolded
  const measures: HarmonyMeasure[] = []
  let partStart = 0
  for (const part of unfolded.parts.values()) {
    const count = Math.max(part.melody.length, part.bass.length)
    const resolved = resolveScorePitches(part.melody, unfoldedSemantics)
    let cursor = partStart
    for (let index = 0; index < count; index++) {
      const melody = part.melody[index], bass = part.bass[index]
      const first = melody?.events[0]
      const meterCount = first?.meterCount ?? melody?.multiRestState?.meterCount ?? unfolded.meterCount
      const meterUnit = first?.meterUnit ?? melody?.multiRestState?.meterUnit ?? unfolded.meterUnit
      const start = cursor
      const duration = Math.max(measureLength(melody, meterCount, meterUnit), measureLength(bass, meterCount, meterUnit))
      const key = first?.key ?? melody?.multiRestState?.key ?? unfolded.key
      const tones: MelodyTone[] = []
      let eventStart = start
      const markers: Array<{ beat: number; chord: HarmonyChord }> = []
      for (const event of melody?.events ?? []) {
        if (event.chord !== undefined) {
          const chord = explicitChord(event.chord, key)
          if (chord) markers.push({ beat: eventStart, chord })
        }
        if (event.kind !== 'rest' && !event.unpitched) {
          const slots = event.kind === 'tuplet' ? event.pitches.length : 1
          const toneDuration = event.beats / Math.max(1, slots)
          for (let slot = 0; slot < event.pitches.length; slot++) {
            if (event.pitches[slot] === '0') continue
            const pitch = resolvedPitch(event, resolved, slot)
            if (pitch !== undefined) tones.push({ pitchClass: pitch % 12, start: eventStart + (event.kind === 'tuplet' ? slot * toneDuration : 0), duration: toneDuration })
          }
        }
        eventStart += event.beats
      }
      const end = start + duration
      const segments: HarmonyMeasure[] = []
      if (markers.length) {
        if (markers[0]!.beat > start) segments.push({ start, end: markers[0]!.beat, key, tones: tones.filter(tone => tone.start < markers[0]!.beat), scoreStart: start, scoreEnd: end })
        for (let marker = 0; marker < markers.length; marker++) {
          const current = markers[marker]!
          const segmentEnd = markers[marker + 1]?.beat ?? end
          segments.push({ start: current.beat, end: segmentEnd, key, tones: tones.filter(tone => tone.start >= current.beat && tone.start < segmentEnd), chord: current.chord, scoreStart: start, scoreEnd: end })
        }
      } else segments.push({ start, end, key, tones, scoreStart: start, scoreEnd: end })
      measures.push(...segments)
      cursor += duration
    }
    partStart = cursor
  }
  const chords = infer(measures)
  return measures.flatMap((measure, index) => accompanimentForChord(chords[index]!, measure.start, measure.end))
}
