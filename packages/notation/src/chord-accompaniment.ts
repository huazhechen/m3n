import { m3nChord } from './m3n-harmony.js'
import { parseKey, keyModeIntervals } from './notation/m3n-primitives.js'
import { resolveScorePitches } from './notation/score-rules.js'
import { unfoldScorePerformance } from './notation/performance-order.js'
import type { ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreDocument, ScoreEvent, ScoreMeasure } from './notation/score-document.js'
import type { PerformanceNote } from './performance.js'

type HarmonyChord = { root: number; intervals: number[]; degree?: number; bass?: number; none?: boolean }
type MelodyTone = { pitchClass: number; start: number; duration: number }
type HarmonyMeasure = { start: number; end: number; key: string; tones: MelodyTone[]; bassTones: MelodyTone[]; chord?: HarmonyChord; unit: number; count: number; source?: string; section?: string }

const natural: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const accidental: Record<string, number> = { '': 0, n: 0, s: 1, ss: 2, x: 2, f: -1, ff: -2 }
function midi(value: string) {
  const [letter, octave, alter = ''] = value.split(':')
  return 12 * (Number(octave) + 1) + (natural[letter!] ?? 0) + (accidental[alter] ?? 0)
}

function namedPitch(name: string) {
  return (natural[name[0]!.toLowerCase()]! + (name.includes('#') ? 1 : -1) * (name.length - 1) + 12) % 12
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
  if (symbol === 'N.C.') return { root: 0, intervals: [], none: true }
  const match = /^([A-G](?:#{1,2}|b{1,2})?)(.*?)(?:\/([A-G][#b]?))?$/.exec(symbol)
  if (!match) return undefined
  const root = namedPitch(match[1]!)
  return { root, intervals: chordQuality(match[2]!), bass: match[3] ? namedPitch(match[3]) : undefined,
    degree: candidates(key).find(chord => chord.root === root)?.degree }
}

function candidates(key: string): HarmonyChord[] {
  const { tonic, mode } = parseKey(key)
  const root = namedPitch(tonic)
  const scale = keyModeIntervals(mode)
  const chords = scale.map((degree, index) => {
    const third = (scale[(index + 2) % 7]! + ((index + 2 >= 7) ? 12 : 0)) - degree
    const fifth = (scale[(index + 4) % 7]! + ((index + 4 >= 7) ? 12 : 0)) - degree
    return { root: (root + degree) % 12, intervals: [0, third, fifth], degree: index + 1 }
  })
  const dominant = chords[4]!
  chords.push({ ...dominant, intervals: [0, 4, 7] })
  chords.push({ ...dominant, intervals: [0, 4, 7, 10] })
  if (mode === 'm') {
    chords.push({ ...chords[6]!, intervals: [0, 4, 7] }) // borrowed major bVII
    chords.push({ ...chords[3]!, intervals: [0, 4, 7] }) // borrowed major IV
  }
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

// Weight pitch classes by sounding time. A sustained note crossing a strong
// beat counts even when it started on a syncopation.
function localScore(chord: HarmonyChord, measure: HarmonyMeasure) {
  if (chord.none) return 0
  let sum = 0, weight = 0
  for (const tone of measure.tones) {
    const interval = (tone.pitchClass - chord.root + 12) % 12
    const down = tone.start === measure.start
    const middle = measure.start + (measure.end - measure.start) / 2
    const accent = down ? 1.25 : tone.start <= middle && tone.start + tone.duration > middle ? 1.12 : 1
    const duration = tone.duration * accent
    // Sevenths and ninths can be supplied by the melody over a plain triad.
    const fit = interval === 0 ? 1.05 : chord.intervals.includes(interval) ? 1
      : interval === 11 && chord.intervals[1] === 4 ? .66
      : interval === 2 || interval === 10 ? .58
      : interval === 5 || interval === 9 ? .2 : -.65
    sum += duration * fit
    weight += duration
  }
  let bass = 0, bassWeight = 0
  for (const tone of measure.bassTones) {
    const interval = (tone.pitchClass - chord.root + 12) % 12
    const value = interval === 0 ? 2 : interval === 7 ? 1 : chord.intervals.includes(interval) ? .25 : -1.5
    bass += value * tone.duration
    bassWeight += tone.duration
  }
  return (weight ? 4 * sum / weight : 0) + (bassWeight ? 1.8 * bass / bassWeight : 0)
}

// Function-aware first-order weights. Phrase templates below carry the stronger
// long-range prior, while melody and bass remain the evidence for each bar.
const progressions = new Set([14, 15, 16, 25, 36, 41, 45, 51, 53, 56, 62, 64])
function transitionScore(previous: HarmonyChord, current: HarmonyChord) {
  if (!previous.degree || !current.degree) return 0
  if (previous.degree === current.degree) return -.08
  return progressions.has(10 * previous.degree + current.degree) ? .42 : -.1
}

// Common four-bar popular-song progressions. Each pattern is a prior whose
// strength is scaled by how well its four chords fit the melody and bass.
const phrases = [
  { degrees: [1, 6, 4, 5], weight: 2.1 },
  { degrees: [1, 5, 6, 4], weight: 2.15 },
  { degrees: [6, 4, 1, 5], weight: 2.4 },
  { degrees: [1, 4, 5, 1], weight: 1.6 },
  { degrees: [1, 4, 6, 5], weight: 1.25 },
  { degrees: [1, 6, 2, 5], weight: 1.45 },
  { degrees: [6, 5, 4, 1], weight: 1.3 },
  { degrees: [4, 5, 3, 6], weight: 1.35 },
  { degrees: [3, 6, 2, 5], weight: 1.25 },
  { degrees: [2, 5, 1, 6], weight: 1.4 },
  { degrees: [1, 5, 4, 5], weight: 1.4 },
]
const minorPhrases = [
  { degrees: [1, 6, 3, 7], weight: 2.5 },
  { degrees: [1, 7, 6, 7], weight: 1.6 },
  { degrees: [6, 7, 1, 1], weight: 1.5 },
  { degrees: [1, 4, 5, 1], weight: 1.8 },
  { degrees: [1, 6, 4, 5], weight: 1.6 },
  { degrees: [2, 5, 1, 1], weight: 1.7 },
]

type Path = { score: number; chord: HarmonyChord; previous?: Path; history: HarmonyChord[] }

function infer(measures: HarmonyMeasure[]) {
  let paths: Path[] = []
  const result: HarmonyChord[] = []
  const finish = () => {
    let path = paths.reduce<Path | undefined>((best, item) => !best || item.score > best.score ? item : best, undefined)
    const segment: HarmonyChord[] = []
    while (path) { segment.push(path.chord); path = path.previous }
    result.push(...segment.reverse())
  }
  let priorKey: string | undefined, priorSection: string | undefined
  for (const [index, measure] of measures.entries()) {
    const reset = measure.key !== priorKey || measure.section !== priorSection || measure.chord?.none
    if (reset && paths.length) { finish(); paths = [] }
    const options = measure.chord ? [measure.chord] : candidates(measure.key)
    const next: Path[] = []
    for (const chord of options) {
      const emission = localScore(chord, measure)
      const priors = paths
      if (!priors.length) {
        next.push({ score: emission, chord, history: chord.none ? [] : [chord] })
        continue
      }
      for (const previous of priors) {
        const history = previous.history
        const transition = history.length ? transitionScore(history.at(-1)!, chord) : 0
        const window = [...history.slice(-3), chord]
        let phrase = 0
        if (window.length === 4 && window.every(item => item.degree !== undefined)
          && measures.slice(index - 3, index + 1).every(item => item.key === measure.key && !item.chord)) {
          const degrees = window.map(item => item.degree)
          for (const pattern of (parseKey(measure.key).mode === 'm' ? minorPhrases : phrases)) {
            if (pattern.degrees.every((degree, slot) => degree === degrees[slot])) {
              const support = window.reduce((sum, item, slot) => sum + fitPhraseChord(item, measures[index - 3 + slot]!), 0) / 4
              if (support > -1) phrase = Math.max(phrase, pattern.weight * Math.max(.2, Math.min(1.4, support / 2.8)))
            }
          }
        }
        const nextHistory = chord.none ? [] : [...history, chord].slice(-3)
        next.push({ score: previous.score + emission + transition + phrase, chord, previous, history: nextHistory })
      }
    }
    // Exact states are identified by the last three functional labels. This
    // retains enough context for phrase priors without unbounded path growth.
    const states = new Map<string, Path>()
    for (const path of next) {
      const key = path.history.map(item => `${item.degree ?? item.root}:${item.intervals.join('.')}`).join('|')
      const current = states.get(key)
      if (!current || path.score > current.score) states.set(key, path)
    }
    paths = [...states.values()]
    priorKey = measure.key
    priorSection = measure.section
  }
  if (paths.length) finish()
  return result
}

function fitPhraseChord(chord: HarmonyChord, measure: HarmonyMeasure) {
  return localScore(chord, measure)
}

// Pattern positions and gate lengths are in meter units. Keep the third
// sounding against the bass, then unfold the other voices above it.
function accompanimentForChord(chord: HarmonyChord, measure: HarmonyMeasure) {
  const { start, end, unit, count } = measure
  if (chord.none || end <= start) return []
  const step = 4 / unit
  const notes: PerformanceNote[] = []
  const bass = 36 + (chord.bass ?? chord.root)
  const pitch = (interval: number) => {
    const key = 48 + (chord.root + interval) % 12
    return key < bass + 7 ? key + 12 : key
  }
  const strike = (offset: number, duration: number, key: number, velocity: number, channel = 3) => {
    const beat = start + offset * step
    if (beat >= end - 1e-7) return
    notes.push({ start: beat, end: Math.min(end, beat + duration * step), pitch: key, channel, velocity })
  }
  const length = (end - start) / step
  const third = pitch(chord.intervals[1]!)
  const fifth = pitch(chord.intervals[2]!)
  const upper = pitch(chord.intervals[3] ?? 0)
  strike(0, length * .92, bass, 54, 2)
  strike(0, Math.min(length, 2.85), third, 50)
  if (chord.bass !== undefined && chord.bass !== chord.root && (chord.intervals.length > 3 || length < 2)) {
    strike(0, length, pitch(0), 41)
  }
  if (length < 2) {
    strike(0, length, fifth, 42)
    if (chord.intervals.length > 3) strike(0, length, upper, 40)
  } else if (count % 3 === 0 && length >= 3) {
    for (let beat = 0; beat < length; beat += 3) {
      if (beat) strike(beat, 2.85, third, 46)
      strike(beat + 1, 1.85, fifth, 43)
      strike(beat + 2, .92, upper, 40)
    }
  } else {
    strike(.5, 1.4, fifth, 42)
    strike(1, 1.85, upper, 46)
    for (let beat = 2; beat < length; beat += 2) {
      strike(beat, 1.8, fifth, 45)
      strike(beat + 1, .9, third, 41)
      // Leave space under a busy vocal line. Answer a sustained note or rest.
      const fill = start + (beat + 1.5) * step
      if (measure.tones.length && !measure.tones.some(tone => tone.start >= fill - .5 * step && tone.start < fill + .5 * step)) {
        strike(beat + 1.5, .45, upper, 36)
      }
    }
  }
  return notes
}

/** Infer a key-aware, phrase-contextual chord path and render a restrained low accompaniment. */
export function compileChordAccompaniment(document: ScoreDocument, semantics?: ScoreSemantics): PerformanceNote[] {
  const unfolded = unfoldScorePerformance(document, semantics)
  const unfoldedSemantics = semantics?.unfolded
  const notes: PerformanceNote[] = []
  let partStart = 0
  for (const part of unfolded.parts.values()) {
    const measures: HarmonyMeasure[] = []
    const count = Math.max(part.melody.length, part.bass.length)
    const resolved = resolveScorePitches(part.melody, unfoldedSemantics)
    const resolvedBass = resolveScorePitches(part.bass, unfoldedSemantics)
    let cursor = partStart
    for (let index = 0; index < count; index++) {
      const melody = part.melody[index], bass = part.bass[index]
      const first = melody?.events[0]
      const meterCount = first?.meterCount ?? melody?.multiRestState?.meterCount ?? unfolded.meterCount
      const meterUnit = first?.meterUnit ?? melody?.multiRestState?.meterUnit ?? unfolded.meterUnit
      const start = cursor
      if (melody?.interlude) continue
      const duration = Math.max(measureLength(melody, meterCount, meterUnit), measureLength(bass, meterCount, meterUnit))
      const key = first?.key ?? melody?.multiRestState?.key ?? unfolded.key
      const tones: MelodyTone[] = []
      const bassTones: MelodyTone[] = []
      let eventStart = start
      const markers: Array<{ beat: number; chord: HarmonyChord }> = []
      let bassStart = start
      for (const event of bass?.events ?? []) {
        if (event.kind !== 'rest' && !event.unpitched) {
          const slot = event.kind === 'tuplet' ? event.pitches.length : 1
          for (let i = 0; i < event.pitches.length; i++) {
            if (event.pitches[i] === '0') continue
            const pitch = resolvedPitch(event, resolvedBass, i)
            if (pitch !== undefined) bassTones.push({ pitchClass: pitch % 12, start: bassStart, duration: event.beats / Math.max(1, slot) })
          }
        }
        bassStart += event.beats
      }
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
      const meter = { count: meterCount, unit: meterUnit, source: first?.playbackId?.replace(/-rend\d+$/, ''), section: melody?.sectionName }
      if (!duration) continue
      const pickup = start === partStart && duration < meterCount * 4 / meterUnit
      if (!markers.length || markers[0]!.beat > start) {
        const until = markers[0]?.beat ?? end
        const melodyTones = tones.filter(tone => tone.start < until)
        const silent = pickup || !melodyTones.length
        measures.push({ start, end: until, key, tones: melodyTones, bassTones, ...meter,
          chord: silent ? { root: 0, intervals: [], none: true } : undefined })
      }
      for (const [i, marker] of markers.entries()) {
        measures.push({ start: marker.beat, end: markers[i + 1]?.beat ?? end, key, tones: [], bassTones, ...meter, chord: marker.chord })
      }
      cursor += duration
    }
    const chords = infer(measures)
    for (const [index, measure] of measures.entries()) {
      notes.push(...accompanimentForChord(chords[index]!, measure))
    }
    partStart = cursor
  }
  return notes
}
