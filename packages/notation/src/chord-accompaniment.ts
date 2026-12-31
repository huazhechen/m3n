import { cycleEvidence } from './harmony-cycle.js'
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
// Internal switches for controlled comparisons in the offline audit.
type HarmonyRule = 'cycles' | 'cadences' | 'ornaments' | 'rhythm'
type HarmonyMeasure = {
  start: number; end: number; key: string; tones: MelodyTone[]; bassTones: MelodyTone[]
  chord?: HarmonyChord; unit: number; count: number; tempo: number; source?: string; section?: string
  harmonyMode?: string
  pentatonic?: number
  embellishments?: boolean
  sequence?: { root: number; weight: number }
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
    const down = tone.start === measure.start
    const middle = measure.start + (measure.end - measure.start) / 2
    const accent = down ? 1.5 : tone.start <= middle && tone.start + tone.duration > middle ? 1.18 : .9
    const duration = tone.duration * accent
    const target = orderedTones[index + 1]
    const resolution = interval === 5 && target && Math.abs(target.start - tone.start - tone.duration) < 1e-7
      && (tone.duration > 1 || target.duration >= tone.duration || (tone.duration >= .75 && target.duration >= .5 && measure.cycleHint?.root === chord.root))
      && target.pitchClass === (chord.root + chord.intervals[1]!) % 12
    const fit = resolution ? 1 : interval === 0 ? 1.1 : chord.intervals.includes(interval) ? 1
      : interval === 11 && chord.intervals[1] === 4 ? .66
      : interval === 2 || interval === 10 ? .58
      : interval === 5 || interval === 9 ? .2 : -.65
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

function harmonicRhythm(measures: HarmonyMeasure[], disabled: ReadonlySet<HarmonyRule>) {
  const result: HarmonyMeasure[] = []
  for (let i = 0; i < measures.length;) {
    const first = measures[i]!
    const { tonic, mode } = parseKey(first.key)
    const base = (namedPitch(tonic) + (mode === 'm' ? 3 : 0)) % 12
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
    if (!split) {
      const hints = disabled.has('cycles') ? [] : cycleEvidence(beats)
      for (let j = i; j < end; j++) {
        const m = measures[j]!
        const hint = hints[j - i]
        const primary = hint && [0, 5, 7].includes(hint.root)
        const strength = primary ? 1 : 1 - (m.pentatonic ?? 0)
        const cycleHint = hint && !altered(m.tones) && !m.bassTones.length && !closingTonic(j, m)
          ? { root: (base + hint.root) % 12, weight: Math.min(.15, hint.weight) * strength } : undefined
        result.push({ ...m, cycleHint })
      }
      i = end
      continue
    }
    const sequence = disabled.has('cycles') ? [] : sequenceHints(beats)
    const evidence = disabled.has('cycles') ? [] : cycleEvidence(beats, 2)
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
        const cycleHint = bonus && !clearTriad && !altered(tones) && !m.bassTones.length && !closingTonic(j, m)
          ? { root: (bonus.root + base) % 12, weight: bonus.weight } : undefined
        // Avoid spelling a seventh by combining two different harmonies.
        const arpeggio = (cycleHint && cycleHint.weight > 1) || splitArpeggios.every(Boolean) ? halfArpeggio : full
        const cadence = offset === 2 && (j === end - 1 ||
          m.tones.every(t => t.start + t.duration <= m.end - 1))
        result.push({ ...m, start, end: stop, tones, sequence: hint, cycleHint, bassTones: sliceTones(m.bassTones, start, stop),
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
  for (const [i, tone] of measure.tones.entries()) {
    if (tone.duration < .5 * beat) continue
    const interval = (tone.pitchClass - chord.root + 12) % 12
    if (chord.intervals.includes(interval)) continue
    const splitThird = interval === 3 && chord.intervals[1] === 4
    if (!splitThird && !chord.intervals.some(pc => (pc + 1) % 12 === interval)) continue
    const next = measure.tones[i + 1]
    const resolves = next && Math.abs(next.start - tone.start - tone.duration) < 1e-7
      && [1, 2].includes((tone.pitchClass - next.pitchClass + 12) % 12)
      && chord.intervals.includes((next.pitchClass - chord.root + 12) % 12)
    if (!resolves && tone.duration >= .75 * beat) conflict = true
    const strength = tone.duration >= .75 * beat ? 1 : tone.start === measure.start ? .35 : .1
    cost += strength * (resolves && tone.duration <= 1 ? .1 : 1)
  }
  return { tension: Math.min(3, 1.6 * cost), conflict }
}

function contextScore(chord: HarmonyChord, measure: HarmonyMeasure) {
  if (measure.chord) return 0
  const { tension, conflict } = tensionCost(chord, measure)
  // A repeated pattern cannot excuse a sustained unresolved dissonance.
  const suppress = measure.embellishments && conflict
  const bonus = measure.cycleHint?.root === chord.root && !suppress ? measure.cycleHint.weight : 0
  // Reduce the cycle bonus when two half-bar votes enter a single bar.
  const local = localScore(chord, measure) + (measure.context ? .75 : 1) * bonus
  const context = measure.context
  if (!context) {
    if (!measure.pentatonic || measure.bassTones.length) return local - tension
    const primary = chord.degree === 1 ? 1.6 : chord.degree === 4 || chord.degree === 5 ? 1.1 : 0
    return local - tension + measure.pentatonic * (primary - (chord.intervals.length > 3 ? .5 : 0))
  }
  const root = (chord.root - context.base + 12) % 12
  const degree = keyModeIntervals('').indexOf(root)
  let prior = chord.degree === 1 ? .35 : chord.degree === 4 || chord.degree === 5 ? .2 : 0
  if (!measure.bassTones.length) prior *= 1 + 2 * (measure.pentatonic ?? 0)
  if (measure.harmonyMode === 'm') {
    // In minor, prefer i, iv and v over a diversion to III via VII.
    if (chord.degree === 7) prior -= .25
    if (chord.degree === 4 || chord.degree === 5) prior += .2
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
  const seventh = intervals.length > 3
  const minor = intervals[1] === 3
  const diatonicMinor = [1, 2, 5, 6].includes(degree)
  const chromatic = degree < 0 || (intervals[1] !== 5 && minor !== diatonicMinor)
  const third = (chord.root + intervals[1]!) % 12
  const evidence = measure.tones.some(t => t.pitchClass === third)
  const pitches = context.arpeggio
  const spelled = pitches?.size === intervals.length
    && intervals.every(n => pitches.has((chord.root + n) % 12))
  // In minor, a natural v also spells the upper voices of IIImaj7.
  const ambiguous = measure.harmonyMode === 'm' && chord.degree === 5 && minor
  const hasSeventh = seventh && measure.tones.some(t => (!measure.embellishments || t.duration >= .75 * 4 / measure.unit)
    && t.pitchClass === (chord.root + intervals[3]!) % 12)
  // A held seventh over a supporting third or fifth gives a stronger
  // indication than an isolated extension in a fast melody.
  const anchored = hasSeventh && measure.tones.some(t => t.duration >= .5 * 4 / measure.unit
    && [0, intervals[1], intervals[2]].includes((t.pitchClass - chord.root + 12) % 12))
  const cost = (seventh ? anchored ? .15 : hasSeventh ? .4 : 1.2 : 0) + (chromatic ? evidence && degree >= 0 ? .25 : 1.4 : 0)
    + (intervals[1] === 5 ? 1.3 : 0)
  const upperTriad = measure.harmonyMode === 'm' && chord.degree === 3 && seventh
    && pitches?.size === 3 && intervals.slice(1).every(n => pitches.has((chord.root + n) % 12))
  const rooted = spelled && !ambiguous && chord.root === context.parent.tones[0]?.pitchClass
  const support = rooted ? 9 : (spelled && !ambiguous) || upperTriad ? 6 : 0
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
  const dominant = previous.chord.degree === 5 && chord.degree === 1
  const predominant = (previous.chord.degree === 2 || previous.chord.degree === 4) && chord.degree === 5
  const fifth = (chord.root - previous.chord.root + 12) % 12 === 5
  const weight = harmonyTransitionWeight(previous.node, node, mode)
    + (measure.context && mode === 'm' && (dominant || predominant) ? .2 : 0)
  const context = measure.context
  if (!context) return weight
  if (!context.second) {
    const common = previous.chord.intervals.some(n => chord.intervals.includes((previous.chord.root + n - chord.root + 12) % 12))
    const smooth = common && previous.chord.root !== chord.root
    return weight + (fifth ? .55 : smooth ? .15 : 0)
  }
  if (previous.chord.root === chord.root) {
    return previous.chord.intervals.every((n, i) => chord.intervals[i] === n)
      && previous.chord.intervals.length === chord.intervals.length ? 0 : -Infinity
  }
  if (!measure.tones.length || !context.parent.tones.some(t => t.start < measure.start)) return -Infinity
  // Faster internal motion when the melody moves, but avoid a split
  // just for a brief chromatic decoration of the tonic.
  const minorDecoration = mode === 'm' && dominant
    && context.parent.tones[0]?.pitchClass === chord.root
  const cost = Math.max(.4, .8 - .4 * context.splitStrength + context.rhythmCost + (minorDecoration ? .8 : 0))
  return .8 * weight + (fifth ? .25 : 0) - cost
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
    const pentatonic = mode ? 0 : pentatonicStrength(phrase)
    for (const measure of phrase) {
      measure.embellishments = !disabled.has('ornaments')
      measure.harmonyMode = mode
      measure.pentatonic = pentatonic
    }
    start = end
  }
  measures = harmonicRhythm(measures, disabled)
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
    // Delay the third under a melodic 4–3 suspension. The melody already
    // supplies the fourth, so the fifth can support it until it resolves.
    const pattern = [third, fifth, upper, fifth, third, fifth, upper, fifth]
    if (!measure.chord && chord.intervals[1] === 4) {
      for (const [i, tone] of measure.tones.entries()) {
        const slot = (tone.start - start) * 2
        const next = measure.tones[i + 1]
        if (slot % 4 || tone.pitchClass !== (chord.root + 5) % 12 || !next
            || next.pitchClass !== (chord.root + 4) % 12
            || Math.abs(tone.start + tone.duration - next.start) > 1e-7) continue
        const resolution = (next.start - start) * 2
        for (let k = slot; k < resolution; k += 4) pattern[k] = fifth
        if (Number.isInteger(resolution)) pattern[resolution] = third
      }
    }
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
    for (const { chord, measure } of inferHarmony(measures)) {
      notes.push(...accompanimentForChord(chord, measure))
    }
    partStart = cursor
  }
  return notes
}
