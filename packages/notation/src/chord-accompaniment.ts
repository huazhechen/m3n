import { tonalChords } from './harmony-vocabulary.js'
import { cycleEvidence, type CyclePlan } from './harmony-cycle.js'
import { m3nChord } from './m3n-harmony.js'
import { parseKey, keyModeIntervals } from './notation/m3n-primitives.js'
import { resolveScorePitches } from './notation/score-rules.js'
import { unfoldScorePerformance } from './notation/performance-order.js'
import type { ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreDocument, ScoreEvent, ScoreMeasure } from './notation/score-document.js'
import type { PerformanceNote } from './performance.js'
import { harmonyNode, harmonyTransitionWeight, type HarmonyNode } from './chord-progression-graph.js'

type HarmonyChord = {
  // A whole-bar proposal binds both halves. Other obligations must be
  // verified against the actual predecessor/successor in the chosen path.
  id?: number; whole?: boolean; target?: number; incoming?: number[]
  root: number; intervals: number[]; degree?: number; node?: HarmonyNode; bass?: number; none?: boolean
}
type MelodyTone = { pitch?: number; pitchClass: number; start: number; duration: number }
// Internal switches for controlled comparisons in the offline audit.
type HarmonyRule = 'cycles' | 'cadences' | 'ornaments' | 'rhythm' | 'functions' | 'progressions' | 'joint' | 'discovery' | 'pitchContext'
type HarmonyMeasure = {
  start: number; end: number; key: string; tones: MelodyTone[]; bassTones: MelodyTone[]
  writtenMelody?: MelodyTone[]
  chord?: HarmonyChord; unit: number; count: number; tempo: number; source?: string; section?: string
  harmonyMode?: string
  harmonicMinor?: boolean
  pentatonic?: number
  embellishments?: boolean
  sequence?: { root: number; weight: number }
  allowPlan?: boolean
  cycleHint?: { root: number; weight: number }
  context?: {
    base: number; cadence: boolean; ending?: number; rhythmCost: number; splitStrength: number; second: boolean; parent: HarmonyMeasure; arpeggio?: Set<number>
  }
}

const natural: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const accidental: Record<string, number> = { '': 0, n: 0, s: 1, ss: 2, x: 2, f: -1, ff: -2 }
function midi(value: string) {
  const [letter, octave, alter = ''] = value.split(':')
  return 12 * (Number(octave) + 1) + (natural[letter!] ?? 0) + (accidental[alter] ?? 0)
}

function namedPitch(name: string) {
  return (natural[name[0]!.toLowerCase()]! + (name.includes('#') ? 1 : -1) * (name.length - 1) + 12) % 12
}

export function relativeMajorPitch(key: string) {
  const { tonic, mode } = parseKey(key)
  return (namedPitch(tonic) + (mode === 'm' ? 3 : 0)) % 12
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
  if (/9|11|13/.test(quality)) intervals.push(2)
  if (/11|13/.test(quality)) intervals.push(5)
  if (/13/.test(quality)) intervals.push(9)
  return intervals
}

function explicitChord(raw: string, key: string): HarmonyChord | undefined {
  const symbol = m3nChord(raw, key)?.symbol
  if (!symbol) return undefined
  if (symbol === 'N.C.') return { root: 0, intervals: [], none: true }
  const match = /^([A-G](?:#{1,2}|b{1,2})?)(.*?)(?:\/([A-G][#b]?))?$/.exec(symbol)
  if (!match) return undefined
  const root = namedPitch(match[1]!)
  const intervals = chordQuality(match[2]!)
  const mode = parseKey(key).mode
  const base = relativeMajorPitch(key)
  const table = mode && mode !== 'm' ? fallbackChords(key) : tonalChords(base, mode === 'm')
  const mapped = table.find(chord => chord.root === root && chord.intervals.join('.') === intervals.join('.'))
  return { root, intervals, bass: match[3] ? namedPitch(match[3]) : undefined,
    degree: mapped?.degree }
}

function fallbackChords(key: string): HarmonyChord[] {
  const { tonic, mode } = parseKey(key)
  const root = namedPitch(tonic)
  const scale = keyModeIntervals(mode)
  const chords: HarmonyChord[] = scale.map((degree, index) => {
    const third = (scale[(index + 2) % 7]! + ((index + 2 >= 7) ? 12 : 0)) - degree
    const fifth = (scale[(index + 4) % 7]! + ((index + 4 >= 7) ? 12 : 0)) - degree
    return { root: (root + degree) % 12, intervals: [0, third, fifth], degree: index + 1 }
  })
  const seventhChords = scale.map((degree, index) => {
    const third = (scale[(index + 2) % 7]! + ((index + 2 >= 7) ? 12 : 0)) - degree
    const fifth = (scale[(index + 4) % 7]! + ((index + 4 >= 7) ? 12 : 0)) - degree
    const seventh = (scale[(index + 6) % 7]! + ((index + 6 >= 7) ? 12 : 0)) - degree
    return { root: (root + degree) % 12, intervals: [0, third, fifth, seventh], degree: index + 1 }
  })
  const dominant = chords[4]!
  chords.push({ ...dominant, intervals: [0, 4, 7, 10] })
  chords.push(...seventhChords)
  chords.push({ ...chords[3]!, intervals: [0, 3, 7] }, { ...chords[3]!, intervals: [0, 3, 7, 10] })
  return chords
}

function sameHarmony(a: HarmonyChord, b: HarmonyChord) {
  return a.root === b.root && a.intervals.length === b.intervals.length
    && a.intervals.every((n, i) => n === b.intervals[i])
}

// Only inspect notes in the proposed span. If evidence needs a full bar,
// the decoder must actually hold that chord across the midpoint.
export function tonalOptions(m: HarmonyMeasure, next: HarmonyMeasure | undefined, base: number, minor: boolean, whole = false) {
  const choices = tonalChords(base, minor)
  const options: HarmonyChord[] = whole ? [] : choices.slice(0, 6)
  const beat = 4 / m.unit
  const pc = (n: number) => (base + n) % 12
  const notes = m.tones
  const tail = notes.at(-1)
  const following = next?.tones[0]
  const joined = (a: MelodyTone, b: MelodyTone) => Math.abs(a.start + a.duration - b.start) < .05 * beat
  const connects = next && !next.chord?.none && next.key === m.key && next.section === m.section
    && Math.abs(next.start - m.end) < 1e-7 && tail
    && (next.chord ? m.end - tail.start - tail.duration < .05 * beat
      : following && following.start - tail.start - tail.duration < .05 * beat)
  const moves = (from: number, to: number) => notes.some((t, i) => {
    const target = notes[i + 1] ?? (connects ? following : undefined)
    return t.pitchClass === pc(from) && target?.pitchClass === pc(to) && joined(t, target)
      && (t.pitch === undefined || target.pitch === undefined || Math.abs(target.pitch - t.pitch) <= 2)
  })
  const stable = (n: number) => notes.some((t, i) => {
    if (t.pitchClass !== pc(n)) return false
    const before = notes[i - 1], after = notes[i + 1] ?? (connects ? following : undefined)
    const step = (other: MelodyTone) => [1, 2, 10, 11].includes((other.pitchClass - t.pitchClass + 12) % 12)
    if (before && after && n !== 8 && t.duration <= beat && joined(before, t) && joined(t, after)
        && step(before) && step(after) && t.start !== m.start) return false
    if (t.duration >= .75 * beat) return true
    if (after && joined(t, after) && t.pitchClass === after.pitchClass && t.duration + after.duration >= .75 * beat) return true
    if (t.duration < .5 * beat || t.start !== m.start) return false
    return !(after && joined(t, after) && step(after) && (after.duration > t.duration || (before && step(before))))
  })
  const bass = (n: number) => m.bassTones.some(t => t.pitchClass === pc(n) && t.duration >= .5 * beat)
  const anchor = (n: number) => bass(n) || (m.cycleHint?.root === pc(n) && m.cycleHint.weight >= 1)
  const arrival = (n: number, third: number) => connects && (next.chord
    ? next.chord.root === pc(n) && next.chord.intervals[1] === third
    : following?.pitchClass === pc(n) && following.duration >= .5 * beat)
  const add = (id: number, target?: number, incoming?: number[]) => {
    if (target !== undefined && !connects) return
    options.push({ ...choices[id - 1]!, whole, target: target === undefined ? undefined : pc(target), incoming })
  }
  const descending = moves(9, 8) && moves(8, 7)
  const leading = moves(8, 9) || (stable(8) && !descending && notes.some(t =>
    t.pitchClass === pc(8) && t.duration >= .75 * beat))
  const support = anchor(4) || (stable(4) && stable(11))
  const cadence = (support || (minor && stable(4))) && arrival(9, 3)
  // A chromatic third in major must tonicize vi. Without it, require
  // both a preparation and an actual resolution on the chosen path.
  if ((minor && (leading || (bass(4) && stable(11) && !stable(7)))) || moves(8, 9)) {
    add(7)
    if (stable(2)) add(8)
    else if (moves(2, 0) || cadence) add(8, 9)
  } else if ((leading && (support || stable(4) || stable(11))) || (cadence && !stable(7))) {
    const incoming = !minor && !leading ? [pc(2), pc(5)] : undefined
    add(7, 9, incoming)
    if (stable(2) || moves(2, 0) || cadence) add(8, 9, incoming)
  }
  const dominant = anchor(7) || (stable(7) && (stable(11) || stable(2))) || (stable(11) && stable(2))
  const majorArrival = arrival(0, 4)
  if (dominant || (majorArrival && (stable(7) || stable(11)))) {
    if (!minor && stable(5)) add(9)
    else if (majorArrival || moves(5, 4)) add(9, 0)
  }
  for (const [id, root, fourth, third, fifth] of [[10, 7, 0, 11, 2], [11, 0, 5, 4, 7]] as const) {
    if (!stable(fourth) || (stable(third) && !moves(fourth, third))) continue
    if (anchor(root) || (stable(root) && stable(fifth))) add(id)
    else if (stable(root) || stable(fifth) || moves(fourth, third)) {
      add(id, undefined, [pc(root)])
      add(id, root)
      if (id === 10 && majorArrival && (stable(root) || stable(fifth))) add(id, 0)
    }
  }
  return options
}

function allowedTransition(a: HarmonyChord, b: HarmonyChord, second: boolean) {
  // A whole proposal is shared by both halves, including its obligations.
  if (second && (a.whole || b.whole)) return a === b
  if (b.incoming && (!b.incoming.includes(a.root) || a.none || (b.intervals[1] === 5 && a.intervals[1] !== 4))) return false
  if (a.target === undefined) return true
  return b.root === a.target && !b.none && b.intervals[1] === (a.id === 7 || a.id === 8 ? 3 : 4)
}

function inferredMode(measures: HarmonyMeasure[]) {
  const { tonic, mode } = parseKey(measures[0]!.key)
  if (mode) return mode
  const major = namedPitch(tonic)
  const minor = (major + 9) % 12
  let balance = 0, raisedLeading = false
  for (const measure of measures) for (const tone of measure.tones) {
    if (tone.pitchClass === (minor + 11) % 12) raisedLeading = true
    const weight = tone.duration * (tone.start === measure.start ? 2 : 1)
    if (tone.pitchClass === minor) balance += weight
    if (tone.pitchClass === major) balance -= weight
  }
  return raisedLeading && balance > 0 ? 'm' : ''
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
  const orderedTones = [...measure.tones].sort((a, b) => a.start - b.start)
  for (const [index, tone] of orderedTones.entries()) {
    const interval = (tone.pitchClass - chord.root + 12) % 12
    const down = Math.abs(tone.start - measure.start) < .05 * 4 / measure.unit
    const middle = measure.start + (measure.end - measure.start) / 2
    const accent = down ? 1.5 : tone.start <= middle && tone.start + tone.duration > middle ? 1.18 : .9
    const duration = tone.duration * accent
    const target = orderedTones[index + 1]
    const resolution = interval === 5 && target && Math.abs(target.start - tone.start - tone.duration) < 1e-7
      && (tone.duration > 1 || target.duration >= tone.duration || (tone.duration >= .75 && target.duration >= .5 && measure.cycleHint?.root === chord.root))
      && target.pitchClass === (chord.root + chord.intervals[1]!) % 12
    const short = tone.duration <= .5 * 4 / measure.unit && !!measure.embellishments
    // An altered tone earns passing-note credit only from its actual
    // direction and arrival. Pitch class alone cannot distinguish # from b.
    const chromaticStep = short && target
      && (tone.pitch === undefined || target.pitch === undefined || Math.abs(target.pitch - tone.pitch) === 1)
      && Math.abs(target.start - tone.start - tone.duration) < 1e-7
      && [1, 11].includes((target.pitchClass - tone.pitchClass + 12) % 12)
      && chord.intervals.includes((target.pitchClass - chord.root + 12) % 12)
    const fit = resolution ? 1 : interval === 0 ? 1.1 : chord.intervals.includes(interval) ? 1
      : interval === 11 && chord.intervals[1] === 4 ? (short ? .35 : .25)
      : interval === 2 || interval === 10 ? (short ? .4 : .25)
      : interval === 5 || interval === 9 ? (short ? .2 : .05) : -.65
    const previous = orderedTones[index - 1]
    const step = (other: MelodyTone | undefined) => other && [1, 2, 10, 11].includes((other.pitchClass - tone.pitchClass + 12) % 12)
    const passing = !chord.intervals.includes(interval) && step(previous) && step(target)
    let value = fit + (passing ? .34 : 0)
    if (measure.embellishments && !chord.intervals.includes(interval) && !resolution && tone.duration <= .5) {
      const member = (note: MelodyTone) => chord.intervals.includes((note.pitchClass - chord.root + 12) % 12)
      const joined = previous && Math.abs(previous.start + previous.duration - tone.start) < 1e-7
      const resolves = target && Math.abs(tone.start + tone.duration - target.start) < 1e-7 && member(target)
      // Passing/neighbor notes need both anchors. An accented appoggiatura
      // needs a real resolution to a longer chord tone, without a rest.
      value = fit
      if (resolves && step(target)) {
        if (joined && member(previous) && step(previous)) value = Math.max(value, .85)
        else if (joined && step(previous) && target.duration >= tone.duration) value = Math.max(value, .45)
        else if (down && target.duration > tone.duration) value = Math.max(value, .65)
      }
    }
    if (chromaticStep && !chord.intervals.includes(interval)) value = Math.max(value, .6)
    // In ascending melodic minor the raised sixth can lead through
    // the raised seventh to the tonic, two semitones then one.
    const arrival = orderedTones[index + 2]
    if (short && measure.harmonyMode === 'm' && target && arrival && chord.degree === 1
        && (tone.pitchClass + 3) % 12 === chord.root && (target.pitchClass + 1) % 12 === chord.root
        && arrival.pitchClass === chord.root && Math.abs(target.start - tone.start - tone.duration) < 1e-7
        && Math.abs(arrival.start - target.start - target.duration) < 1e-7) value = Math.max(value, .6)
    // A staccato phrase has fewer sustained notes to anchor the harmony.
    // An isolated attack should have chordal support, even if it is short.
    const gap = target ? target.start - tone.start - tone.duration : measure.end - tone.start - tone.duration
    if (gap > .05 * 4 / measure.unit && !chord.intervals.includes(interval)) value = Math.min(value, 0)
    sum += duration * value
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

// Relative to the major scale, even in the relative minor. Compress
// sevenths/suspensions to their functional root; keep V/vi distinct.
function functionDegree(chord: HarmonyChord) {
  if (!chord.id) return 0
  if (chord.id <= 6) return chord.id
  if (chord.id <= 8) return 7 // applied dominant, not the diatonic leading-tone chord
  return chord.id === 11 ? 1 : 5
}

// Three distinct harmonies distinguish an actual preparation and
// resolution from an isolated pair. Rearticulating a chord is neutral.
function phraseBonus(from: number, middle: number, to: number) {
  if (!from || !middle || !to || middle === to) return 0
  if ((from === 2 || from === 4) && middle === 5 && to === 1) return .65
  if ((from === 2 || from === 4) && middle === 7 && to === 6) return .65
  if (from === 4 && middle === 5 && (to === 3 || to === 6)) return .6
  if (from === 5 && middle === 3 && to === 6) return .55
  if (from === 6 && (middle === 2 || middle === 4) && to === 5) return .45
  if (from === 6 && middle === 4 && to === 1) return .55
  if (from === 4 && middle === 1 && to === 5) return .4
  if (from === 1 && middle === 5 && to === 6) return .4
  return 0
}

type Path = { from: number; score: number; chord: HarmonyChord; node?: HarmonyNode; previous?: Path }

function sliceTones(tones: MelodyTone[], start: number, end: number) {
  const result: MelodyTone[] = []
  for (const tone of tones) {
    const from = Math.max(start, tone.start)
    const duration = Math.min(end, tone.start + tone.duration) - from
    if (duration > 1e-7) result.push({ ...tone, start: from, duration })
  }
  return result
}

function arpeggioPitches(tones: MelodyTone[]) {
  if (tones.length < 4 || tones.some(t => t.duration < .5)) return
  return new Set(tones.map(t => t.pitchClass))
}

function canSplit(m: HarmonyMeasure) {
  return !m.chord && ((m.count === 4 && m.unit === 4) || (m.count === 6 && m.unit === 8))
    && Math.abs(m.end - m.start - m.count * 4 / m.unit) < 1e-7
    && ['', 'm'].includes(parseKey(m.key).mode)
}

// A change in the melody alone is weak evidence. Look for two groups
// that each spell part of a triad but cannot share a diatonic triad.
function splitEvidence(beats: number[][], base: number) {
  const scale = keyModeIntervals('')
  const fits = (start: number) => {
    const notes = beats[start]!.flatMap((duration, pc) =>
      duration + beats[start + 1]![pc]! >= .5 ? [pc] : [])
    if (notes.length < 2) return []
    return scale.filter((_, degree) => notes.every(pc =>
      [0, 2, 4].some(offset => scale[(degree + offset) % 7] === pc)))
  }
  const left = fits(base), right = fits(base + 2)
  return left.length && right.length && !left.some(root => right.includes(root)) ? 1 : 0
}

// Ascending fourths recur in both major and relative minor. A sequence
// should have evidence across four distinct harmonies, not just a final V-I.
// Compare changing every bar with changing twice per bar.
function sequenceHints(beats: number[][]) {
  const scale = keyModeIntervals('')
  const fits = Array.from({ length: beats.length / 2 }, (_, i) => {
    const mass = beats[2 * i]!.map((v, j) => 1.5 * v + beats[2 * i + 1]![j]!)
    const total = mass.reduce((a, b) => a + b, 0)
    return scale.map((_, index) => {
      const tone = (offset: number) => mass[scale[(index + offset) % 7]!]!
      return (tone(0) + tone(2) + tone(4) + .6 * tone(6)) / Math.max(1, total)
    })
  })
  const hints: ({ root: number; weight: number } | undefined)[] = []
  for (const span of [1, 2]) {
    for (let start = 0; start + 4 * span <= fits.length; start += span) {
      const paths = scale.map((_, degree) => {
        const phases = Array.from({ length: 4 * span }, (_, j) => (degree + 3 * Math.floor(j / span)) % 7)
        const support = phases.reduce((sum, d, j) => sum + fits[start + j]![d]!, 0) / phases.length
        return { phases, support }
      }).sort((a, b) => b.support - a.support)
      const best = paths[0]!
      const weight = Math.min(1, 4 * (best.support - .6), 5 * (best.support - paths[1]!.support))
      if (weight <= 0) continue
      for (const [j, d] of best.phases.entries()) {
        if ((hints[start + j]?.weight ?? 0) < weight) hints[start + j] = { root: scale[d]!, weight }
      }
    }
  }
  return hints
}

function harmonicRhythm(measures: HarmonyMeasure[], disabled: ReadonlySet<HarmonyRule>, starts: Map<number, CyclePlan[]>) {
  const result: HarmonyMeasure[] = []
  for (let i = 0; i < measures.length;) {
    const first = measures[i]!
    const { mode } = parseKey(first.key)
    const base = relativeMajorPitch(first.key)
    const split = canSplit(first)
    const complete = (m: HarmonyMeasure) => !m.chord && m.count === first.count && m.unit === first.unit
      && m.key === first.key && m.section === first.section
      && Math.abs(m.end - m.start - m.count * 4 / m.unit) < 1e-7
    if (!complete(first) || !['', 'm'].includes(mode)) {
      result.push(first)
      i++
      continue
    }
    let end = i + 1
    while (end < measures.length && complete(measures[end]!)) end++
    const compound = split && first.unit === 8
    const width = split ? 4 : 2
    const step = (first.end - first.start) / width
    // In 6/8 group each dotted beat into its attack and two lighter eighths.
    const sliceOffset = (slot: number) => slot * step - (compound && slot % 2 ? .25 : 0)
    const beats = Array.from({ length: (end - i) * width }, () => Array<number>(12).fill(0))
    for (let j = i; j < end; j++) {
      const m = measures[j]!
      for (let k = 0; k < width; k++) {
        const beat = beats[(j - i) * width + k]!
        for (const t of sliceTones(m.tones, m.start + sliceOffset(k), m.start + sliceOffset(k + 1))) {
          const pc = (t.pitchClass + 12 - base) % 12
          beat[pc] = beat[pc]! + t.duration
        }
      }
    }
    const scale = keyModeIntervals('')
    const altered = (tones: MelodyTone[]) => tones.some(t => !scale.includes((t.pitchClass + 12 - base) % 12))
    const closingTonic = (j: number, m: HarmonyMeasure) => j === end - 1
      && m.tones.every(t => t.pitchClass === (base + (m.harmonyMode === 'm' ? 9 : 0)) % 12)
    const plans: CyclePlan[] = []
    const evidence = disabled.has('cycles') ? [] : cycleEvidence(beats, split ? 2 : 1,
      !disabled.has('progressions'), disabled.has('joint') ? undefined : plans, !disabled.has('discovery'))
    for (const plan of plans) {
      plan.start += result.length
      plan.end += result.length
      plan.roots = plan.roots.map(root => (root + base) % 12)
      const group = starts.get(plan.start) ?? []
      group.push(plan)
      starts.set(plan.start, group)
    }
    if (!split) {
      for (let j = i; j < end; j++) {
        const m = measures[j]!
        const hint = evidence[j - i]
        const primary = hint && [0, 5, 7].includes(hint.root)
        const strength = primary ? 1 : 1 - (m.pentatonic ?? 0)
        const allowPlan = !altered(m.tones) && !m.bassTones.length && !closingTonic(j, m)
        const cycleHint = hint && allowPlan
          ? { root: (base + hint.root) % 12, weight: Math.min(.15, hint.weight) * strength } : undefined
        result.push({ ...m, cycleHint, allowPlan })
      }
      i = end
      continue
    }
    const sequence = disabled.has('cycles') ? [] : sequenceHints(beats)
    const splits = Array.from({ length: end - i }, (_, k) => splitEvidence(beats, 4 * k))
    for (let j = i; j < end; j++) {
      const m = measures[j]!
      const full = arpeggioPitches(m.tones)
      const last = m.tones.at(-1)
      const gap = last ? m.end - last.start - last.duration : 0
      const sustained = last && last.duration >= 2 && m.tones.length > 1
      const boundary = j === end - 1 || gap >= .75 || sustained
      const ending = !disabled.has('cadences') && boundary ? last?.pitchClass : undefined
      const neighbors = splits.slice(Math.max(0, j - i - 2), j - i + 3)
      const frequency = neighbors.reduce<number>((sum, value) => sum + value, 0) / neighbors.length
      const half = (m.end - m.start) / 2
      const held = m.tones.some(t => t.start < m.start + half && t.start + t.duration > m.start + half)
      // Stay on a supporting chord if both halves rest on the same
      // accented note. Do not chase a passing note between them.
      const repeated = m.tones.some(t => Math.abs(t.start - m.start - half) < 1e-7 && t.duration >= 1 &&
        m.tones.some(earlier => earlier.pitchClass === t.pitchClass && earlier.start < t.start))
      const rhythmCost = disabled.has('rhythm') ? 0 : held || repeated ? .5
        : -splits[j - i]! * (.6 + .5 * frequency + (boundary ? .3 : 0))
      // A complete broken triad in root position can be an exception even
      // when the surrounding bars change harmony every two beats.
      const root = m.tones[0]?.pitchClass
      const clearTriad = root !== undefined && full?.size === 3 && full.has((root + 7) % 12)
        && (full.has((root + 3) % 12) || full.has((root + 4) % 12))
      const halves = [sliceTones(m.tones, m.start, m.start + half), sliceTones(m.tones, m.start + half, m.end)]
      const splitArpeggios = halves.map(arpeggioPitches)
      for (const offset of [0, 2]) {
        const start = m.start + offset * step, stop = start + half
        const tones = halves[offset / 2]!
        const halfArpeggio = splitArpeggios[offset / 2]
        const index = (j - i) * 2 + offset / 2
        const bonus = evidence[index]
        const chain = sequence[index]
        const hint = chain && !clearTriad && !m.bassTones.length && !altered(tones)
          ? { root: (chain.root + base) % 12, weight: .5 * chain.weight * (1 - (m.pentatonic ?? 0)) } : undefined
        const allowPlan = !altered(tones) && !m.bassTones.length && !closingTonic(j, m)
        const cycleHint = bonus && !clearTriad && allowPlan
          ? { root: (bonus.root + base) % 12, weight: bonus.weight } : undefined
        // Avoid spelling a seventh by combining two different harmonies.
        const arpeggio = (cycleHint && cycleHint.weight > 1) || splitArpeggios.every(Boolean) ? halfArpeggio : full
        const cadence = offset === 2 && (j === end - 1 ||
          m.tones.every(t => t.start + t.duration <= m.end - 1))
        result.push({ ...m, start, end: stop, tones, sequence: hint, cycleHint, allowPlan, bassTones: sliceTones(m.bassTones, start, stop),
          context: { base, cadence, ending: offset ? ending : undefined, rhythmCost,
            splitStrength: bonus?.splitStrength ?? 0, arpeggio, second: offset === 2, parent: m } })
      }
    }
    i = end
  }
  return result
}

// In a mostly pentatonic phrase, the missing fourth and seventh make
// primary chords hard to distinguish from their relative minors by fit alone.
function pentatonicStrength(phrase: HarmonyMeasure[]) {
  if (phrase.every(m => m.chord)) return 0
  const base = namedPitch(parseKey(phrase[0]!.key).tonic)
  const scale = [0, 2, 4, 7, 9]
  const heard = new Set<number>()
  let total = 0, outside = 0
  for (const measure of phrase) for (const tone of measure.tones) {
    const pc = (tone.pitchClass - base + 12) % 12
    total += tone.duration
    if (scale.includes(pc)) heard.add(pc)
    else outside += tone.duration
  }
  if (total < 16 || heard.size < 4) return 0
  return Math.max(0, 1 - outside / total / .12)
}

// A melody note a semitone above a lower chord voice forms a potential
// minor ninth. Distinguish it from a written chord tone (e.g. major 7th)
// and from a short passing tone or a suspension resolving by step.
function tensionCost(chord: HarmonyChord, measure: HarmonyMeasure) {
  let cost = 0, conflict = false
  const beat = measure.context && measure.unit === 8 ? .5 : 1
  for (let i = 0; i < measure.tones.length; i++) {
    const tone = measure.tones[i]!
    const previous = measure.tones[i - 1]
    let duration = tone.duration
    // Group overlaps and rapid rearticulations separated by at most an eighth of a beat.
    while (i + 1 < measure.tones.length) {
      const following = measure.tones[i + 1]!
      if (following.pitchClass !== tone.pitchClass || following.start - tone.start - duration > .125 * beat) break
      duration = Math.max(duration, following.start + following.duration - tone.start)
      i++
    }
    if (duration < .5 * beat) continue
    const interval = (tone.pitchClass - chord.root + 12) % 12
    if (chord.intervals.includes(interval)) continue
    const splitThird = interval === 3 && chord.intervals[1] === 4
    const adjacent = (chord.intervals[1] === 5 && interval === 4)
      || (chord.id === 4 && interval === 6) || (chord.id === 9 && interval === 9)
    if (!adjacent && !splitThird && !chord.intervals.some(pc => (pc + 1) % 12 === interval)) continue
    const next = measure.tones[i + 1]
    const resolves = next && Math.abs(next.start - tone.start - duration) < 1e-7
      && [1, 2].includes((tone.pitchClass - next.pitchClass + 12) % 12)
      && chord.intervals.includes((next.pitchClass - chord.root + 12) % 12)
    const passing = previous && next && duration <= beat
      && Math.abs(previous.start + previous.duration - tone.start) < 1e-7
      && Math.abs(tone.start + duration - next.start) < 1e-7
      && [1, 2].includes((tone.pitchClass - previous.pitchClass + 12) % 12)
      && [1, 2].includes((next.pitchClass - tone.pitchClass + 12) % 12)
      && chord.intervals.includes((previous.pitchClass - chord.root + 12) % 12)
      && chord.intervals.includes((next.pitchClass - chord.root + 12) % 12)
    if (passing) { cost += .1; continue }
    if (!resolves && duration >= .75 * beat) conflict = true
    const strength = duration >= .75 * beat ? 1 : tone.start === measure.start ? .35 : .1
    const suspension = interval === 5 && chord.intervals[1] === 4 && Math.abs(tone.start - measure.start) < 1e-7
    cost += strength * (resolves && duration <= 1 ? (suspension ? .1 : .7) : 1)
  }
  return { tension: Math.min(4, 1.6 * cost) + (conflict ? 2 : 0), conflict }
}

// The only automatic sevenths are dominants. The triad wins ties if
// the melody does not need the seventh.
function seventhCost(chord: HarmonyChord, measure: HarmonyMeasure) {
  if (chord.intervals[3] === undefined) return 0
  const seventh = (chord.root + chord.intervals[3]) % 12
  const sung = (t: MelodyTone) => t.pitchClass === seventh && t.duration >= .5 * 4 / measure.unit
  if (measure.tones.some(sung)) return .2
  if (chord.whole && measure.context?.parent.tones.some(sung)) return .4
  return 1.6
}

function contextScore(chord: HarmonyChord, measure: HarmonyMeasure, dissonance: ReturnType<typeof tensionCost>) {
  if (measure.chord) return 0
  const { tension, conflict } = dissonance
  // A repeated pattern cannot excuse a sustained unresolved dissonance.
  const suppress = measure.embellishments && conflict
  const bonus = measure.cycleHint?.root === chord.root && !suppress ? measure.cycleHint.weight : 0
  // Reduce the cycle bonus when two half-bar votes enter a single bar.
  const local = localScore(chord, measure) + (measure.context ? .75 : 1) * bonus
    - (chord.id ? seventhCost(chord, measure) : 0)
  const context = measure.context
  if (!context) {
    if (chord.id && measure.harmonyMode === 'm') {
      return local - tension + (chord.degree === 1 || chord.degree === 4 ? .25 : 0)
    }
    if (!measure.pentatonic || measure.bassTones.length) {
      const primary = chord.id && [1, 4, 5].includes(chord.degree ?? 0) ? .15 : 0
      return local - tension + primary
    }
    const primary = chord.degree === 1 ? 1.6 : chord.degree === 4 || chord.degree === 5 ? 1.1 : 0
    return local - tension + measure.pentatonic * (primary - (chord.intervals.length > 3 ? .5 : 0))
  }
  let prior = chord.degree === 1 ? .35 : chord.degree === 4 || chord.degree === 5 ? .2 : 0
  if (!measure.bassTones.length) prior *= 1 + 2 * (measure.pentatonic ?? 0)
  if (measure.harmonyMode === '' && (chord.id === 2 || chord.id === 6)) prior += .1
  // A sustained root and third anchor the harmony through brief ornaments.
  const first = context.parent.tones[0]
  const rootOnDownbeat = first?.start === context.parent.start && first.pitchClass === chord.root
  if (rootOnDownbeat && first.duration >= 1
      && context.parent.tones.some(t => t.duration >= 1 && t.pitchClass === (chord.root + chord.intervals[1]!) % 12)) prior += .5
  if (measure.harmonyMode === 'm') {
    if (chord.degree === 7) prior -= .05
    if (chord.degree === 1 && rootOnDownbeat) prior += 1
    if (chord.degree === 4) prior += .2
    if (chord.degree === 5) prior -= .1
  }
  if (context.ending !== undefined) {
    const tonic = (context.base + (measure.harmonyMode === 'm' ? 9 : 0)) % 12
    const final = (context.ending + 12 - tonic) % 12
    // Tonic closure, open dominant, or deceptive arrival on VI.
    if (chord.degree === 1 && [0, 3, 4, 7].includes(final)) prior += final === 0 ? .8 : .3
    if (chord.degree === 5 && [2, 7, 11].includes(final)) prior += .5
    if (chord.degree === 6 && chord.root === context.ending) prior += .35
  } else if (context.cadence && chord.degree === 1) prior += .4
  const { intervals } = chord
  const contains = (pc: number) => context.parent.tones.some(t => t.pitchClass === (context.base + pc) % 12)
  if (contains(8)) {
    // A raised leading tone descending from the minor tonic can decorate
    // the tonic itself. Only boost V when there is independent evidence.
    const tonic = (context.base + 9) % 12
    const descending = measure.harmonyMode === 'm' && context.parent.tones.some((t, i, tones) =>
      t.pitchClass === (context.base + 8) % 12 && tones[i - 1]?.pitchClass === tonic
      && tones[i + 1]?.pitchClass !== tonic)
    if (descending && chord.degree === 1 && rootOnDownbeat) prior += .5
    if (!descending && (chord.id === 7 || chord.id === 8)) prior += contains(4) ? 2 : 1
  }
  const pitches = context.arpeggio
  const spelled = pitches?.size === intervals.length
    && intervals.every(n => pitches.has((chord.root + n) % 12))
  const raised = chord.id === 7 || chord.id === 8
  const cost = (raised && contains(7) ? 1.4 : 0) + (intervals[1] === 5 ? .6 : 0)
  const rooted = spelled && rootOnDownbeat
  const support = rooted ? 9 : spelled ? 6 : 0
  const sequence = measure.sequence?.root === chord.root && !conflict ? measure.sequence.weight : 0
  // A sustained sixth above the bass often signals the
  // adjacent harmony. Prefer the actual chord tone if one is available.
  let colorCost = 0
  for (const t of measure.tones) {
    const pc = (t.pitchClass - chord.root + 12) % 12
    if (!intervals.includes(pc) && t.duration >= .75 && pc === 9) colorCost += .25
  }
  // Weakly prefer a sonority which includes the exposed end of the
  // melodic gesture. Never count a short upbeat as a resting point.
  const last = measure.tones.at(-1)
  const landing = last && last.duration >= .75 && last.start + last.duration >= measure.end - .1
    && intervals.includes((last.pitchClass - chord.root + 12) % 12) ? .35 : 0
  return local + prior + support + sequence + landing - cost - tension - colorCost
}

function stepScore(previous: Path, chord: HarmonyChord, node: HarmonyNode | undefined, mode: string, measure: HarmonyMeasure) {
  const graph = harmonyTransitionWeight(previous.node, node, mode)
  const context = measure.context
  const suspension = previous.chord.intervals[1] === 5 && chord.intervals[1] === 4
    && previous.chord.root === chord.root
  if (!context) return suspension && chord.id ? 1 : graph
  const dominant = previous.chord.degree === 5 && chord.degree === 1
  const predominant = (previous.chord.degree === 2 || previous.chord.degree === 4) && chord.degree === 5
  const fifth = (chord.root - previous.chord.root + 12) % 12 === 5
  const seventh = previous.chord.intervals[3]
  const resolvesSeventh = seventh !== undefined && fifth && chord.intervals[1] !== 5
    && [1, 2].includes((previous.chord.root + seventh - chord.root - chord.intervals[1]! + 24) % 12)
  // The fourth degree can be prepared over ii or IV before V7.
  const nextSeventh = chord.intervals[3]
  const prepared = nextSeventh != null && previous.chord.root !== chord.root
    && previous.chord.intervals.includes((chord.root + nextSeventh - previous.chord.root + 12) % 12)
  const minorKey = mode === 'm'
  // Minor phrases often tonicize III, in which iv–VII–III
  // functions as ii–V–I. Keep the same preference through the pivot.
  const relative = minorKey && ((previous.chord.degree === 4 && chord.degree === 7)
    || (previous.chord.degree === 7 && chord.degree === 3)
    || (previous.chord.degree === 3 && chord.degree === 6))
  const departure = previous.chord.degree === 1 && [2, 4, 6].includes(chord.degree ?? 0)
  const approach = previous.chord.degree === 6 && [2, 4].includes(chord.degree ?? 0)
  const functional = departure || approach || predominant || dominant
  const shared = previous.chord.intervals.some(n => chord.intervals.includes((previous.chord.root + n - chord.root + 12) % 12))
  const motion = previous.chord.root !== chord.root
  const plagal = previous.chord.degree === 4 && chord.degree === 1 && !seventh
  const backwards = previous.chord.degree === 5 && [2, 4].includes(chord.degree ?? 0)
  const weight = graph
    + (measure.harmonicMinor && dominant && previous.chord.intervals[1] === 4 && !context.second ? .5 : 0)
    + (relative || functional ? .2 - .1 * (measure.pentatonic ?? 0) : 0)
    + (plagal ? .1 : 0)
    - (backwards ? .15 : 0)
    + (prepared ? .25 : 0)
    + (resolvesSeventh ? .5 : 0)
    + (minorKey && (dominant || predominant) ? .15 : 0)
  if (context.second) {
    if (sameHarmony(previous.chord, chord)) return 0
    if (!measure.tones.length || !context.parent.tones.some(t => t.start < measure.start)) return -Infinity
  }
  if (suspension) return 1
  if (!context.second) {
    const smooth = shared && motion
    return weight + (fifth ? .2 : smooth ? .15 : 0)
  }
  // Faster internal motion when the melody moves, but avoid a split
  // just for a brief chromatic decoration of the tonic.
  const minorDecoration = minorKey && dominant
    && context.parent.tones[0]?.pitchClass === chord.root
  const cost = Math.max(.45, 1.3 - .65 * context.splitStrength + context.rhythmCost + (minorDecoration ? .8 : 0))
  return .8 * weight + (fifth ? .35 : shared ? .15 : 0) - cost
}

// Look outwards from a contiguous frame in each direction. Stop at
// silence, even inside the adjacent frame. Never infer across a marker.
function surroundingPitches(frames: HarmonyMeasure[], index: number) {
  const focus = frames[index]!
  if (!focus.allowPlan || focus.cycleHint?.weight || !focus.tones.length) return
  const reach = Math.min(2 * 4 / focus.unit, focus.end - focus.start)
  const weights = new Float64Array(12)
  for (const direction of [-1, 1]) {
    const other = frames[index + direction]
    if (!other || other.allowPlan === undefined || other.chord || other.key !== focus.key || other.section !== focus.section ||
      other.count !== focus.count || other.unit !== focus.unit) continue
    const before = direction < 0
    const edge = before ? focus.start : focus.end
    const anchor = before ? focus.tones[0]! : focus.tones.at(-1)!
    if (Math.abs(edge - anchor.start - (before ? 0 : anchor.duration)) > 1e-7) continue
    let distance = 0
    for (const t of before ? [...other.tones].reverse() : other.tones) {
      const gap = before ? edge - t.start - t.duration : t.start - edge
      if (gap > distance + 1e-7 || distance >= reach) break
      const width = Math.min(t.duration, reach - distance)
      const accent = Math.abs(t.start - other.start) < 1e-7 ? 1 : .7
      weights[t.pitchClass]! += accent * width / reach * (1 - (distance + width / 2) / reach)
      distance += width
    }
  }
  return weights
}

export function inferHarmony(measures: HarmonyMeasure[], disabled: ReadonlySet<HarmonyRule> = new Set()) {
  for (let start = 0; start < measures.length;) {
    if (measures[start]!.chord?.none) { start++; continue }
    let end = start + 1
    while (end < measures.length && measures[end]!.key === measures[start]!.key
      && measures[end]!.section === measures[start]!.section
      && !measures[end]!.chord?.none) end++
    const phrase = measures.slice(start, end)
    const mode = inferredMode(phrase)
    const key = parseKey(phrase[0]!.key)
    const leading = (namedPitch(key.tonic) + (key.mode === 'm' ? 11 : 8)) % 12
    const harmonicMinor = mode === 'm' && phrase.some(m => m.tones.some(t => t.pitchClass === leading))
    const pentatonic = mode ? 0 : pentatonicStrength(phrase)
    for (const measure of phrase) {
      measure.embellishments = !disabled.has('ornaments')
      measure.harmonyMode = mode
      measure.harmonicMinor = harmonicMinor
      measure.pentatonic = pentatonic
    }
    start = end
  }
  const starts = new Map<number, CyclePlan[]>()
  measures = harmonicRhythm(measures, disabled, starts)
  let active: { plan: CyclePlan; paths: Path[] }[] = []
  let wholeOptions: HarmonyChord[] = []
  let paths: Path[] = []
  const result: HarmonyChord[] = []
  const finish = () => {
    let path = paths.filter(p => p.chord.target === undefined).reduce<Path | undefined>((best, item) => {
      const close = item.chord.degree === 1 ? .36 : item.chord.degree === 5 ? .12 : 0
      const bestClose = best?.chord.degree === 1 ? .36 : best?.chord.degree === 5 ? .12 : 0
      return !best || item.score + close > best.score + bestClose ? item : best
    }, undefined)
    const segment: HarmonyChord[] = []
    while (path) { segment.push(path.chord); path = path.previous }
    result.push(...segment.reverse())
  }
  let priorKey: string | undefined, priorSection: string | undefined
  for (const [index, measure] of measures.entries()) {
    const reset = measure.key !== priorKey || measure.section !== priorSection || measure.chord?.none
    if (reset && paths.length) { finish(); paths = [] }
    const mode = measure.harmonyMode ?? parseKey(measure.key).mode
    const next: Path[] = []
    const continuing: typeof active = []
    const branches = active.concat((starts.get(index) ?? []).map(plan => ({ plan, paths })))
    const tracks = branches.map(({ plan, paths: prior }) => {
      const output: Path[] = []
      if (index + 1 < plan.end) continuing.push({ plan, paths: output })
      return { plan, prior, output, root: plan.roots[(index - plan.start) % plan.roots.length]! }
    })
    const base = relativeMajorPitch(measure.key)
    const options = measure.chord ? [measure.chord]
      : mode && mode !== 'm' ? fallbackChords(measure.key)
        : tonalOptions(measure, measures[index + 1], base, mode === 'm')
    if (measure.context) {
      if (!measure.context.second) {
        wholeOptions = tonalOptions(measure.context.parent, measures[index + 2], base, mode === 'm', true)
      }
      options.push(...wholeOptions)
    }
    const phraseWeight = disabled.has('functions') ? 0 : 1 - (measure.pentatonic ?? 0)
    const surrounding = disabled.has('pitchContext') ? undefined : surroundingPitches(measures, index)
    const emissions = options.map(chord => {
      const cost = tensionCost(chord, measure)
      return { chord, cost, local: contextScore(chord, measure, cost) }
    })
    const peak = Math.max(...emissions.map(e => e.local))
    for (const { chord, cost, local } of emissions) {
      if (chord.incoming && !(chord.whole && measure.context?.second)) {
        const prior = measures[index - 1]
        const tail = prior?.tones.at(-1)
        const first = measure.tones[0]
        if (!paths.length || !first || !prior || first.start - prior.end >= .05 * 4 / measure.unit) continue
        if (!prior.chord && (!tail || first.start - tail.start - tail.duration >= .05 * 4 / measure.unit)) continue
      }
      // Break near ties only. Resolved and unresolved dissonances
      // retain their local evaluation, with no contextual reward.
      const emission = surrounding && local >= peak - .6 && !cost.tension
        ? local + .25 * chord.intervals.reduce((sum, pc) => sum + surrounding[(chord.root + pc) % 12]!, 0)
        : local
      const node = chord.node ?? harmonyNode(chord.degree, chord.intervals, mode)
      // Preserve the previous distinct function in the DP state. Two
      // paths ending on V can have very different cadence potential.
      const to = phraseWeight ? functionDegree(chord) : 0
      const transitions = new Map<HarmonyChord, number>()
      const free = new Map<number, Path>()
      const advance = (input: Path[], best: Map<number, Path>, bonus: number) => {
        if (!input.length && !paths.length) best.set(0, { score: emission + bonus, chord, node, from: 0 })
        for (const previous of input) {
          if (!allowedTransition(previous.chord, chord, !!measure.context?.second)) continue
          let transition = transitions.get(previous.chord)
          if (transition === undefined) {
            transition = stepScore(previous, chord, node, mode, measure)
            transitions.set(previous.chord, transition)
          }
          if (!Number.isFinite(transition)) continue
          const middle = phraseWeight ? functionDegree(previous.chord) : 0
          const from = to === middle ? previous.from : middle
          const score = previous.score + transition + phraseBonus(previous.from, middle, to) * phraseWeight + emission + bonus
          if (score > (best.get(from)?.score ?? -Infinity)) best.set(from, { score, chord, node, previous, from })
        }
      }
      advance(paths, free, 0)
      // A plan may start only from free paths and rejoin them only at
      // its end. Deviations pay a cost but do not reset the phase.
      // A plan must explain roughly two thirds of its frames to pay
      // for exceptions. Unsupported matches count as exceptions too.
      const supported = tracks.length > 0 && measure.allowPlan && measure.tones.some(t =>
        chord.intervals.includes((t.pitchClass - chord.root + 12) % 12)) && cost.tension === 0
      for (const { plan, prior, output, root } of tracks) {
        const done = index + 1 === plan.end
        const best = done ? free : new Map<number, Path>()
        const match = root === chord.root && supported
        const bonus = (match ? .3 : -.55) * plan.strength * (1 - .7 * (measure.pentatonic ?? 0))
        advance(prior, best, bonus)
        if (!done) output.push(...best.values())
      }
      next.push(...free.values())
    }
    active = continuing
    paths = next
    priorKey = measure.chord?.none ? undefined : measure.key
    priorSection = measure.section
  }
  if (paths.length) finish()
  const spans: { measure: HarmonyMeasure; chord: HarmonyChord }[] = []
  measures.forEach((measure, i) => {
    const chord = result[i]!
    const last = spans.at(-1)
    if (measure.context?.second && last && sameHarmony(last.chord, chord)) last.measure = measure.context.parent
    else spans.push({ measure, chord })
  })
  return spans
}

// Pattern positions and gate lengths are in meter units.
function accompanimentForChord(chord: HarmonyChord, measure: HarmonyMeasure) {
  const { start, end, unit, count } = measure
  if (chord.none || end <= start) return []
  const step = 4 / unit
  const notes: PerformanceNote[] = []
  const bass = 36 + (chord.bass ?? chord.root)
  const pitch = (interval: number) => {
    const key = 48 + (chord.root + interval) % 12
    const usual = key < bass + 7 ? key + 12 : key
    // Keep close dissonances out of the melody register. Retain the
    // requested bass and every chord member even when no octave is ideal.
    const risk = (p: number) => measure.tones.reduce((sum, t) => {
      if (t.pitch === undefined || t.duration < .75 * step) return sum
      const distance = Math.abs(t.pitch - p)
      return sum + (distance === 1 ? 3 : distance === 13 ? 2 : distance === 11 ? 1 : 0)
    }, 0)
    const alternate = usual === key ? key + 12 : key
    return alternate > bass && alternate <= 65 && risk(alternate) < risk(usual) ? alternate : usual
  }
  const strike = (offset: number, duration: number, key: number, velocity: number, channel = 3) => {
    const beat = start + offset * step
    if (beat >= end - 1e-7) return
    // Keep the bass present but let the upper arpeggio carry more of the
    // harmonic color. The melody defaults to velocity 96, so cap the upper
    // voices slightly below it while lifting their quiet repeated notes.
    const accompanimentVelocity = channel === 2
      ? Math.min(66, Math.round(velocity * 1.25))
      : Math.min(80, Math.round(velocity * 1.6))
    notes.push({ start: beat, end: Math.min(end, beat + duration * step), pitch: key, channel, velocity: accompanimentVelocity })
  }
  const length = (end - start) / step
  const third = pitch(chord.intervals[1]!)
  const fifth = pitch(chord.intervals[2]!)
  const upper = pitch(chord.intervals[3] ?? 0)
  const tripleMeter = count === 3 && unit === 4 && length >= 2.5
  const compoundMeter = count % 3 === 0 && length >= 3 && !tripleMeter
  if (!tripleMeter && !compoundMeter) strike(0, length * .92, bass, 48, 2)
  if (chord.bass !== undefined && chord.bass !== chord.root && (chord.intervals.length > 3 || length < 2)) {
    strike(0, length, pitch(0), 41)
  }
  if (length < 2) {
    strike(0, length, third, 50)
    strike(0, length, fifth, 42)
    if (chord.intervals.length > 3) strike(0, length, upper, 40)
  } else if (count === 4 && unit === 4 && (length >= 3.5 || measure.context)) {
    const bar = measure.context?.parent ?? measure
    const density = bar.tones.length / (bar.end - bar.start)
    const thin = density > 1.7 || measure.tempo >= 160
    const pattern = [third, fifth, upper, fifth, third, fifth, upper, fifth]
    for (let slot = 0; slot < Math.min(length * 2, 8); slot += thin ? 2 : 1) {
      strike(slot / 2, .44, pattern[slot]!, slot === 0 ? 44 : 38)
    }
  } else if (tripleMeter) {
    // A brief full attack leaves room for two compact waltz responses.
    const root = pitch(0)
    strike(0, .82, bass, 48, 2)
    for (const beat of [1, 2]) {
      strike(beat, .72, root, 42)
      strike(beat, .72, third, 44)
      strike(beat, .72, fifth, 40)
      if (chord.intervals.length > 3) strike(beat, .72, upper, 38)
    }
  } else if (compoundMeter) {
    // Compound meters have two dotted-beat groups, each with a bass and a
    // lighter chord response. Do not treat all six eighths as three quarters.
    for (let beat = 0; beat < length; beat += 3) {
      strike(beat, 1.32, bass, 48, 2)
      strike(beat + .5, .42, third, 42)
      strike(beat + .5, .42, fifth, 38)
    }
  } else {
    strike(0, Math.min(length, 2.85), third, 50)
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
  // The arpeggio is a response to the complete attack. A slash bass
  // outside the chord does not stand in for any of its voices.
  for (let offset = 0; offset < length; offset += compoundMeter ? 3 : length) {
    const sounding = new Set(notes.filter(n => n.start === start + offset * step).map(n => n.pitch % 12))
    for (const interval of chord.intervals) {
      const key = pitch(interval)
      if (!sounding.has(key % 12)) strike(offset, .44, key, interval === 7 ? 38 : 40)
    }
  }
  return notes.sort((a, b) => a.start - b.start)
}

/** Use the same unfolded spans for playback and offline score audits. */
export function harmonyParts(document: ScoreDocument, semantics?: ScoreSemantics) {
  const unfolded = unfoldScorePerformance(document, semantics)
  const unfoldedSemantics = semantics?.unfolded
  const parts: HarmonyMeasure[][] = []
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
            if (pitch !== undefined) tones.push({ pitch, pitchClass: pitch % 12, start: eventStart + (event.kind === 'tuplet' ? slot * toneDuration : 0), duration: toneDuration })
          }
        }
        eventStart += event.beats
      }
      const end = start + duration
      const meter = { count: meterCount, unit: meterUnit, tempo: first?.tempo ?? document.tempo, source: first?.playbackId?.replace(/-rend\d+$/, ''), section: melody?.sectionName }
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
        const stop = markers[i + 1]?.beat ?? end
        measures.push({ start: marker.beat, end: stop, key, tones: [], bassTones, ...meter, chord: marker.chord,
          writtenMelody: sliceTones(tones, marker.beat, stop) })
      }
      cursor += duration
    }
    parts.push(measures)
    partStart = cursor
  }
  return parts
}

// Optimise octaves only after rhythm and full attacks are fixed. Each
// repeated pitch class keeps the same register throughout the span.
type Voicing = { pitches: number[]; cost: number; previous?: Voicing; notes: PerformanceNote[] }

function registerCost(pitch: number, notes: PerformanceNote[], tones: MelodyTone[]) {
  let risk = 0
  for (const tone of tones) {
    if (tone.pitch === undefined) continue
    const gap = Math.abs(pitch - tone.pitch)
    const severity = gap === 1 ? 3 : gap === 13 ? 2 : gap === 11 ? 1 : 0
    if (!severity) continue
    for (const note of notes) {
      const overlap = Math.min(note.end, tone.start + tone.duration) - Math.max(note.start, tone.start)
      if (overlap > 0) risk += severity * overlap
    }
  }
  return risk
}

function voiceMotion(a: number[], b: number[]) {
  // Bidirectional nearest voices permit a seventh to enter or leave.
  const movement = (from: number[], to: number[]) => from.reduce((cost, p) => {
    const jump = Math.min(...to.map(q => Math.abs(p - q)))
    return cost + jump + 2 * Math.max(0, jump - 5)
  }, 0)
  return movement(a, b) + movement(b, a)
}

function voiceAccompaniment(spans: ReturnType<typeof inferHarmony>) {
  const result: PerformanceNote[] = []
  let paths: Voicing[] = []
  const finish = () => {
    if (!paths.length) return
    let best: Voicing | undefined = paths.reduce((a, b) => a.cost <= b.cost ? a : b)
    while (best) {
      for (const note of best.notes) {
        if (note.channel === 3) note.pitch = best.pitches.find(p => p % 12 === note.pitch % 12)!
      }
      best = best.previous
    }
    paths = []
  }
  for (const [i, { chord, measure }] of spans.entries()) {
    const notes = accompanimentForChord(chord, measure)
    result.push(...notes)
    const prior = spans[i - 1]?.measure
    if (!notes.length || measure.key !== prior?.key || measure.section !== prior?.section ||
      measure.start !== prior?.end) finish()
    if (!notes.length) continue
    const upper = notes.filter(n => n.channel === 3)
    const bass = notes.find(n => n.channel === 2)!.pitch
    const original = [...new Set(upper.map(n => n.pitch))]
    let choices: number[][] = [[]]
    for (const pitch of original) {
      const other = pitch >= 60 ? pitch - 12 : pitch + 12
      const options = [pitch]
      if (other <= 65 && other > bass) {
        const group = upper.filter(n => n.pitch === pitch)
        const melody = measure.writtenMelody ?? measure.tones
        const delta = registerCost(other, group, melody) - registerCost(pitch, group, melody)
        if (delta < 0) options[0] = other
        else if (delta === 0 && other >= bass + 5) options.push(other)
      }
      choices = choices.flatMap(prefix => options.map(p => [...prefix, p]))
    }
    paths = choices.map(pitches => {
      let previous: Voicing | undefined, cost = Infinity
      for (const path of paths) {
        const value = path.cost + voiceMotion(path.pitches, pitches)
        if (value < cost) { previous = path; cost = value }
      }
      const moved = pitches.filter((p, j) => p !== original[j]).length
      return { notes, pitches, previous, cost: (previous ? cost : 0) + 2 * moved }
    })
  }
  finish()
  return result
}

export function compileChordAccompaniment(document: ScoreDocument, semantics?: ScoreSemantics): PerformanceNote[] {
  return harmonyParts(document, semantics).flatMap(part => voiceAccompaniment(inferHarmony(part)))
}
