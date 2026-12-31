import { harmonyContext } from './harmony-context.js'
import { m3nChord } from './m3n-harmony.js'
import { parseKey, keyModeIntervals } from './notation/m3n-primitives.js'
import { resolveScorePitches } from './notation/score-rules.js'
import { unfoldScorePerformance } from './notation/performance-order.js'
import type { ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreDocument, ScoreEvent, ScoreMeasure } from './notation/score-document.js'
import type { PerformanceNote } from './performance.js'
import { harmonyNode, harmonyTransitionWeight, type HarmonyNode } from './chord-progression-graph.js'

type HarmonyChord = { root: number; intervals: number[]; degree?: number; node?: HarmonyNode; bass?: number; none?: boolean }
type MelodyTone = { pitchClass: number; start: number; duration: number }
type HarmonyMeasure = {
  start: number; end: number; key: string; tones: MelodyTone[]; bassTones: MelodyTone[]
  chord?: HarmonyChord; unit: number; count: number; tempo: number; source?: string; section?: string
  harmonyMode?: string
  pentatonic?: number
  context?: ReturnType<typeof harmonyContext>[number] & {
    base: number; second: boolean; parent: HarmonyMeasure; arpeggio?: Set<number>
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
  const intervals = chordQuality(match[2]!)
  const mapped = candidates(key).find(chord => chord.root === root && chord.intervals.join('.') === intervals.join('.'))
  return { root, intervals, bass: match[3] ? namedPitch(match[3]) : undefined,
    degree: mapped?.degree, node: mapped?.node }
}

function candidates(key: string, harmonyMode?: string): HarmonyChord[] {
  const { tonic, mode: keyMode } = parseKey(key)
  const mode = harmonyMode ?? keyMode
  const keyRoot = namedPitch(tonic)
  // A major key signature often accompanies music centered on its relative
  // minor. In that case the inferred tonic is a minor third below the written
  // key, while the score's pitch spelling and note resolution stay unchanged.
  const root = mode === 'm' && keyMode !== 'm' ? (keyRoot + 9) % 12 : keyRoot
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
  if (mode === 'm') {
    chords.push({ ...chords[6]!, intervals: [0, 4, 7] }) // borrowed major bVII
    chords.push({ ...chords[3]!, intervals: [0, 4, 7] }) // borrowed major IV
    chords.push({ ...chords[3]!, intervals: [0, 4, 7, 11] }) // borrowed major IVmaj7
  } else {
    chords.push({ ...chords[3]!, intervals: [0, 3, 7] }) // borrowed minor iv
    chords.push({ ...chords[3]!, intervals: [0, 3, 7, 10] }) // borrowed minor iv7
    if (!mode) {
      // Common major-key mixture and applied dominant harmony. Keep these as
      // explicit functional candidates so chromatic roots enter the same graph.
      chords.push(
        { root: (root + 10) % 12, intervals: [0, 4, 7], node: 'bVII' },
        { root: (root + 8) % 12, intervals: [0, 4, 7], node: 'bVI' },
        { root: (root + 3) % 12, intervals: [0, 4, 7], node: 'bIII' },
        { root: (root + 2) % 12, intervals: [0, 4, 7], node: 'II' },
        { root: (root + 2) % 12, intervals: [0, 4, 7, 10], node: 'II7' },
      )
    }
  }
  return chords
}

const majorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const minorProfile = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

function keyProfileScore(measures: HarmonyMeasure[], root: number, profile: number[]) {
  const observed = Array(12).fill(0) as number[]
  for (const measure of measures) for (const tone of measure.tones) {
    const accent = tone.start === measure.start ? 1.35 : tone.start < measure.start + (measure.end - measure.start) / 2 ? 1.08 : .92
    observed[tone.pitchClass] = (observed[tone.pitchClass] ?? 0) + tone.duration * accent
  }
  const expected = Array(12).fill(0) as number[]
  profile.forEach((value, degree) => { expected[(root + degree) % 12] = value })
  const meanObserved = observed.reduce((sum, value) => sum + value, 0) / 12
  const meanExpected = expected.reduce((sum, value) => sum + value, 0) / 12
  const covariance = observed.reduce((sum, value, index) => sum + (value - meanObserved) * (expected[index]! - meanExpected), 0)
  const observedSpread = Math.sqrt(observed.reduce((sum, value) => sum + (value - meanObserved) ** 2, 0))
  const expectedSpread = Math.sqrt(expected.reduce((sum, value) => sum + (value - meanExpected) ** 2, 0))
  return observedSpread && expectedSpread ? covariance / (observedSpread * expectedSpread) : 0
}

function inferredMode(measures: HarmonyMeasure[]) {
  const { tonic, mode } = parseKey(measures[0]!.key)
  if (mode || measures.some(measure => measure.chord?.none)) return mode
  const majorRoot = namedPitch(tonic)
  const minorRoot = (majorRoot + 9) % 12
  const majorScore = keyProfileScore(measures, majorRoot, majorProfile)
  const minorScore = keyProfileScore(measures, minorRoot, minorProfile)
  const leadingPitch = (minorRoot + 11) % 12
  let totalDuration = 0, leadingDuration = 0
  for (const measure of measures) for (const tone of measure.tones) {
    totalDuration += tone.duration
    if (tone.pitchClass === leadingPitch) leadingDuration += tone.duration
  }
  const raisedLeadingEvidence = totalDuration > 0 && leadingDuration / totalDuration >= .012
  return minorScore > majorScore + .02 && raisedLeadingEvidence ? 'm' : ''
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
    const down = tone.start === measure.start
    const middle = measure.start + (measure.end - measure.start) / 2
    const accent = down ? 1.5 : tone.start <= middle && tone.start + tone.duration > middle ? 1.18 : .9
    const duration = tone.duration * accent
    const fit = interval === 0 ? 1.05 : chord.intervals.includes(interval) ? 1
      : interval === 11 && chord.intervals[1] === 4 ? .66
      : interval === 2 || interval === 10 ? .58
      : interval === 5 || interval === 9 ? .2 : -.65
    const previous = orderedTones[index - 1]
    const next = orderedTones[index + 1]
    const previousStep = previous ? Math.min((tone.pitchClass - previous.pitchClass + 12) % 12, (previous.pitchClass - tone.pitchClass + 12) % 12) : 0
    const nextStep = next ? Math.min((next.pitchClass - tone.pitchClass + 12) % 12, (tone.pitchClass - next.pitchClass + 12) % 12) : 0
    const passing = !chord.intervals.includes(interval) && previousStep > 0 && previousStep <= 2 && nextStep > 0 && nextStep <= 2
    sum += duration * fit
    if (passing) sum += duration * .34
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

type Path = { score: number; chord: HarmonyChord; node?: HarmonyNode; previous?: Path }

function sliceTones(tones: MelodyTone[], start: number, end: number) {
  const result: MelodyTone[] = []
  for (const tone of tones) {
    const from = Math.max(start, tone.start)
    const duration = Math.min(end, tone.start + tone.duration) - from
    if (duration > 1e-7) result.push({ pitchClass: tone.pitchClass, start: from, duration })
  }
  return result
}

function arpeggioPitches(tones: MelodyTone[]) {
  if (tones.length < 4 || tones.some(t => t.duration < .5)) return
  return new Set(tones.map(t => t.pitchClass))
}

function canSplit(m: HarmonyMeasure) {
  return !m.chord && m.count === 4 && m.unit === 4 && Math.abs(m.end - m.start - 4) < 1e-7
    && ['', 'm'].includes(parseKey(m.key).mode)
}

function harmonicRhythm(measures: HarmonyMeasure[]) {
  const result: HarmonyMeasure[] = []
  for (let i = 0; i < measures.length;) {
    const first = measures[i]!
    if (!canSplit(first)) {
      result.push(first)
      i++
      continue
    }
    let end = i + 1
    while (end < measures.length && canSplit(measures[end]!) && measures[end]!.key === first.key
        && measures[end]!.section === first.section) end++
    const { tonic, mode } = parseKey(first.key)
    const base = (namedPitch(tonic) + (mode === 'm' ? 3 : 0)) % 12
    const beats = Array.from({ length: (end - i) * 4 }, () => Array<number>(12).fill(0))
    for (let j = i; j < end; j++) {
      const m = measures[j]!
      for (let k = 0; k < 4; k++) {
        const beat = beats[(j - i) * 4 + k]!
        for (const t of sliceTones(m.tones, m.start + k, m.start + k + 1)) {
          const pc = (t.pitchClass + 12 - base) % 12
          beat[pc] = beat[pc]! + t.duration
        }
      }
    }
    const frames = harmonyContext(beats)
    for (let j = i; j < end; j++) {
      const m = measures[j]!
      const full = arpeggioPitches(m.tones)
      const halves = [sliceTones(m.tones, m.start, m.start + 2), sliceTones(m.tones, m.start + 2, m.end)]
      const splitArpeggios = halves.map(arpeggioPitches)
      for (const offset of [0, 2]) {
        const start = m.start + offset, stop = start + 2
        const tones = halves[offset / 2]!
        const arpeggio = splitArpeggios.every(Boolean) ? splitArpeggios[offset / 2] : full
        const frame = frames[(j - i) * 2 + offset / 2]!
        result.push({ ...m, start, end: stop, tones, bassTones: sliceTones(m.bassTones, start, stop),
          context: { base, ...frame, arpeggio, second: offset === 2, parent: m } })
      }
    }
    i = end
  }
  return result
}

// In a mostly pentatonic phrase, the missing fourth and seventh make
// primary chords hard to distinguish from their relative minors by fit alone.
function pentatonicStrength(phrase: HarmonyMeasure[]) {
  if (phrase.every(m => m.chord || canSplit(m))) return 0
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

function contextScore(chord: HarmonyChord, measure: HarmonyMeasure) {
  const local = localScore(chord, measure)
  const context = measure.context
  if (!context) {
    if (!measure.pentatonic || measure.chord || measure.bassTones.length) return local
    const primary = chord.degree === 1 ? 1.6 : chord.degree === 4 || chord.degree === 5 ? 1.1 : 0
    return local + measure.pentatonic * (primary - (chord.intervals.length > 3 ? .5 : 0))
  }
  const root = (chord.root - context.base + 12) % 12
  const degree = keyModeIntervals('').indexOf(root)
  let prior = context.logits[root]!
  const { intervals } = chord
  // Ab in C can be the third of borrowed iv or the leading tone of vi.
  // F and Ab together favor iv; E and G# favor the applied dominant.
  const contains = (pc: number) => context.parent.tones.some(t => t.pitchClass === (context.base + pc) % 12)
  if (contains(8)) {
    // A raised leading tone descending from the minor tonic can decorate
    // the tonic itself. Only boost V when there is independent evidence.
    const tonic = (context.base + 9) % 12
    const descending = measure.harmonyMode === 'm' && context.parent.tones.some((t, i, tones) =>
      t.pitchClass === (context.base + 8) % 12 && tones[i - 1]?.pitchClass === tonic
      && tones[i + 1]?.pitchClass !== tonic)
    const applied = degree === 2 && intervals[1] === 4
    const borrowed = degree === 3 && intervals[1] === 3
    if (!descending && (applied || borrowed)) prior += contains(borrowed ? 5 : 4) ? 2.9 : 1.8
  }
  if (measure.harmonyMode === 'm') {
    if (degree === 5) prior += .35
    prior *= .72
    if (degree === 2 && intervals[1] === 4) prior += .85
  }
  const seventh = intervals.length > 3
  const minor = intervals[1] === 3
  const diatonicMinor = [1, 2, 5, 6].includes(degree)
  const chromatic = minor !== diatonicMinor
  const third = (chord.root + intervals[1]!) % 12
  const evidence = measure.tones.some(t => t.pitchClass === third)
  // A complete arpeggio is stronger evidence than the statistical prior.
  const pitches = context.arpeggio
  const spelled = pitches?.size === intervals.length
    && intervals.every(n => pitches.has((chord.root + n) % 12))
  // In minor, a natural v also spells the upper voices of IIImaj7.
  const ambiguous = measure.harmonyMode === 'm' && chord.degree === 5 && minor
  // Allow ii7 and the half-diminished leading chord with weaker seventh evidence.
  const commonSeventh = minor && (degree === 1 || degree === 6)
  const seventhCost = (commonSeventh ? -.15 : .04) - .13 * context.seventh
  const chromaticCost = evidence ? -1.4 : .95
  const cost = (seventh ? seventhCost : 0) + (chromatic ? chromaticCost : 0)
  const upperTriad = measure.harmonyMode === 'm' && chord.degree === 3 && seventh
    && pitches?.size === 3 && intervals.slice(1).every(n => pitches.has((chord.root + n) % 12))
  const suspension = intervals[1] === 5
  const suspensionScore = suspension ? .4 * (context.suspended + 2) + (seventh && contains(5) ? .25 : 0) : 0
  const color = (minor ? .10 : -.10) * context.minor + suspensionScore
  const support = (spelled && !ambiguous) || upperTriad ? 6 : 0
  return prior + color + (measure.bassTones.length ? 1 : .25) * local - cost + support
}

function stepScore(previous: Path, chord: HarmonyChord, node: HarmonyNode | undefined, mode: string, measure: HarmonyMeasure) {
  const weight = harmonyTransitionWeight(previous.node, node, mode)
  if (!measure.context) return weight
  const same = previous.chord.root === chord.root
  const fifth = (chord.root - previous.chord.root + 12) % 12 === 5
  const base = measure.context.base
  const from = (previous.chord.root - base + 12) % 12
  const to = (chord.root - base + 12) % 12
  const circle = fifth || (from === 5 && to === 11)
  // In minor, VI can move directly to iv rather than continuing via ii°.
  const predominant = from === 5 && to === 2
  const minorResolution = circle ? 2.4 : predominant ? 1.7 : 0
  const resolution = mode === 'm' ? minorResolution : circle ? .1 : 0
  if (measure.context.second) {
    if (same) return previous.chord.intervals.every((n, i) => chord.intervals[i] === n)
      && previous.chord.intervals.length === chord.intervals.length ? 0 : -Infinity
    if (!measure.tones.length || !measure.context.parent.tones.some(t => t.start < measure.start)) return -Infinity
    // Do not invent a second harmony just to prepare a resolution across the barline.
    const splitCost = mode === 'm' ? 1.65 : .35
    return .35 * weight + .55 * measure.context.change - splitCost + resolution * .1
  }
  return .52 * weight + (same ? 0 : .18 * measure.context.change) + resolution
}

function infer(measures: HarmonyMeasure[]) {
  for (let start = 0; start < measures.length;) {
    if (measures[start]!.chord?.none) { start++; continue }
    let end = start + 1
    while (end < measures.length && measures[end]!.key === measures[start]!.key
      && measures[end]!.section === measures[start]!.section
      && !measures[end]!.chord?.none) end++
    const phrase = measures.slice(start, end)
    const mode = inferredMode(phrase)
    const pentatonic = mode ? 0 : pentatonicStrength(phrase)
    for (const measure of phrase) {
      measure.harmonyMode = mode
      measure.pentatonic = pentatonic
    }
    start = end
  }
  measures = harmonicRhythm(measures)
  let paths: Path[] = []
  const result: HarmonyChord[] = []
  const finish = () => {
    let path = paths.reduce<Path | undefined>((best, item) => {
      const close = item.chord.degree === 1 ? .36 : item.chord.degree === 5 ? .12 : 0
      const bestClose = best?.chord.degree === 1 ? .36 : best?.chord.degree === 5 ? .12 : 0
      return !best || item.score + close > best.score + bestClose ? item : best
    }, undefined)
    const segment: HarmonyChord[] = []
    while (path) { segment.push(path.chord); path = path.previous }
    result.push(...segment.reverse())
  }
  let priorKey: string | undefined, priorSection: string | undefined
  for (const measure of measures) {
    const reset = measure.key !== priorKey || measure.section !== priorSection || measure.chord?.none
    if (reset && paths.length) { finish(); paths = [] }
    const mode = measure.harmonyMode ?? parseKey(measure.key).mode
    const options = measure.chord ? [measure.chord] : candidates(measure.key, mode)
    const next: Path[] = []
    if (measure.context && mode === 'm') {
      options.push({ root: (measure.context.base + 4) % 12, intervals: [0, 4, 7], degree: 5 })
    }
    if (measure.context && !mode && !measure.chord) {
      const dominant = (measure.context.base + 7) % 12
      options.push({ root: dominant, intervals: [0, 5, 7], node: 'V' },
        { root: dominant, intervals: [0, 5, 7, 10], node: 'V7' })
      // Applied dominants of vi and ii, and borrowed minor v.
      for (const [offset, third, node] of [[4, 4, 'III'], [9, 4, 'VI'], [7, 3, 'v']] as const) {
        const root = (measure.context.base + offset) % 12
        options.push({ root, intervals: [0, third, 7], node }, { root, intervals: [0, third, 7, 10], node })
      }
    }
    for (const chord of options) {
      const emission = contextScore(chord, measure)
      const node = chord.node ?? harmonyNode(chord.degree, chord.intervals, mode)
      // Keep only the best predecessor per candidate. No later transition
      // depends on anything earlier than this chord.
      let best: Path | undefined
      let bestScore = -Infinity
      for (const previous of paths) {
        const score = previous.score + stepScore(previous, chord, node, mode, measure)
        if (score > bestScore) { bestScore = score; best = previous }
      }
      if (best || !paths.length) next.push({ score: emission + (best ? bestScore : 0), chord, node, previous: best })
    }
    paths = next
    priorKey = measure.chord?.none ? undefined : measure.key
    priorSection = measure.section
  }
  if (paths.length) finish()
  const spans: { measure: HarmonyMeasure; chord: HarmonyChord }[] = []
  measures.forEach((measure, i) => {
    const chord = result[i]!
    const last = spans.at(-1)
    if (measure.context?.second && last?.chord.root === chord.root) last.measure = measure.context.parent
    else spans.push({ measure, chord })
  })
  return spans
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
    // A restrained waltz pulse: short bass on beat one and two compact chord
    // strokes on beats two and three. Sustained bass plus sustained third made
    // triple meter sound heavy and obscured the harmony changes.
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
    for (const beat of [0, 1.5]) {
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
        measures.push({ start: marker.beat, end: markers[i + 1]?.beat ?? end, key, tones: [], bassTones, ...meter, chord: marker.chord })
      }
      cursor += duration
    }
    for (const { chord, measure } of infer(measures)) {
      notes.push(...accompanimentForChord(chord, measure))
    }
    partStart = cursor
  }
  return notes
}
