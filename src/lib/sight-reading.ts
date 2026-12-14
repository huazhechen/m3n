import type { Meter } from './ear-exercise'
import type { ScoreDocument, ScorePerformance } from '@m3n/notation'
import type { TimedPracticeObserver } from './sight-reading-history'
import { m3nPitch, type PerformanceNote } from '@m3n/notation'
import { harmonicaLayout } from './harmonica-scales'

export const SIGHT_READING_KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'] as const

export const SIGHT_READING_LAST_HOLES = [4, 5, 6, 7, 8] as const
export const SIGHT_READING_TEMPOS = ['free', 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120] as const
const practiceActions = harmonicaLayout()

export const SIGHT_READING_RHYTHMS = [
  { value: 'eighth', label: '八分音符', shortLabel: '8', patterns: ['(* *) * (* *) *', '* (* *) * (* *)'] },
  { value: 'sixteenth', label: '十六分音符', shortLabel: '16', patterns: ['((* * * *)) * * *', '* * ((* * * *)) *'] },
  { value: 'dotted', label: '附点', shortLabel: '附点', patterns: ['*. *. *', '*^. *', '* *^.'] },
  { value: 'triplet', label: '三连音', shortLabel: '三连', patterns: ['([* * *:2]) * * *', '* * ([* * *:2]) *'] },
  { value: 'syncopation', label: '切分', shortLabel: '切分', patterns: ['(*) * (*) * *', '* * (*) * (*)'] },
  { value: 'tie', label: '同音连线', shortLabel: '连线', patterns: [
    '(* *) * * ((* * * *))', '((* * * *)) * * (* *)',
    '(*. (*)) * * (* (* *))', '((* ) *.) * * (* (* *))',
    '(* (* *)) * *. (*)',
    '*. (*) (* *) ((* * * *))', '((* * * *)) (* *) *. (*)',
  ] },
] as const

export const SIGHT_READING_RHYTHM_LEVELS = [
  { label: '无', rhythms: [] },
  { label: '基础', rhythms: ['eighth'] },
  { label: '进阶', rhythms: ['eighth', 'dotted', 'syncopation'] },
  { label: '高级', rhythms: ['eighth', 'sixteenth', 'dotted', 'triplet', 'syncopation', 'tie'] },
] as const

const CONTOURS = [
  { value: 'scale', weight: 4, shapes: [[0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 1, 0]] },
  { value: 'thirds', weight: 3, shapes: [[0, 2, 1], [0, 2, 0], [0, 2, 1, 3], [0, 2, 1, 3, 2]] },
  { value: 'arpeggio', weight: 3, shapes: [[0, 2, 4], [0, 2, 4, 2], [0, 2, 4, 2, 0]] },
  { value: 'fifths', weight: 2.5, shapes: [[0, 4, 3], [0, 4, 0], [0, 4, 3, 2]] },
  { value: 'leaps', weight: 3, shapes: [[0, 5, 4], [0, 6, 5], [0, 7, 6], [0, 5, 3, 6]] },
] as const

export type SightReadingSettings = {
  key: (typeof SIGHT_READING_KEYS)[number]
  lastHole: (typeof SIGHT_READING_LAST_HOLES)[number]
  rhythms: ReadonlyArray<(typeof SIGHT_READING_RHYTHMS)[number]['value']>
  tempo: (typeof SIGHT_READING_TEMPOS)[number]
}
export const DEFAULT_SIGHT_READING_SETTINGS: SightReadingSettings = {
  key: 'C', lastHole: 4, rhythms: ['eighth'], tempo: 'free',
}

export type SightReadingAnswer = { degree: number; accidental?: string; midi: number; name: string; octave: number; movableOctave: number }
export type SightReadingRound = { meter?: Meter; source: string; answers: SightReadingAnswer[]; selection?: { document: ScoreDocument; performance: ScorePerformance; transpose: number; key: SightReadingSettings['key']; from: number; to: number } }
export type SightReadingProgress = {
  index: number
  errors: number
  missed: number[]
  rejected?: number
  accepted?: boolean
  acceptedNext?: boolean
  rhythm?: boolean
  timingIndex?: number
  timing?: '过早' | '稍早' | '精准' | '稍晚' | '过晚' | '漏拍' | '误拍'
  finishedAt?: number
}

const QUARTER_MEASURE = '* * * *'
const CONNECTION_WEIGHTS = [.85, 1.5, 1.35, 1.15, 1.05, 1, .95, .9]
export const SIGHT_READING_ROW_ENDS = [2, 4, 6, 8] as const
const MEASURE_COUNT = SIGHT_READING_ROW_ENDS.at(-1)!
const NATURAL_SEMITONES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const PITCH_ACCIDENTALS: Record<string, readonly [mark: string, semitones: number]> = {
  s: ['♯', 1], f: ['♭', -1],
}
const mod = (value: number, divisor: number) => (value % divisor + divisor) % divisor
const pick = <T,>(choices: readonly T[], random: () => number) => choices[Math.floor(random() * choices.length)]!

function weightedPick<T extends { weight: number }>(choices: readonly T[], random: () => number) {
  let remaining = random() * choices.reduce((sum, choice) => sum + choice.weight, 0)
  for (const choice of choices) {
    remaining -= choice.weight
    if (remaining < 0) return choice
  }
  return choices.at(-1)!
}

export function displaySightReadingPitch(value: string) {
  return value.replaceAll('#', '♯').replaceAll('b', '♭')
}

function pitchInfo(step: number) {
  const octave = Math.floor(step / 7)
  return { degree: mod(step, 7) + 1, suffix: (octave < 0 ? 'd' : 'e').repeat(Math.abs(octave)) }
}

function exercisePitch(step: number, key: string) {
  const { degree, suffix } = pitchInfo(step)
  const token = `${degree}${suffix}`
  const { pname, oct, accidGes } = m3nPitch(token, key)
  const [mark, semitones] = PITCH_ACCIDENTALS[accidGes ?? ''] ?? ['', 0]
  const midi = 12 * (oct + 1) + NATURAL_SEMITONES[pname]! + semitones
  const answer: SightReadingAnswer = { degree, midi, name: pname.toUpperCase() + mark, octave: oct,
    movableOctave: oct - m3nPitch(String(degree), key).oct }
  return { token, answer }
}

type PracticePitch = ReturnType<typeof exercisePitch>

export function sightReadingActions(lastHole: SightReadingSettings['lastHole']) {
  return practiceActions.filter(action => action.hole <= lastHole)
}

export function sightReadingPitches(settings: SightReadingSettings, actions = sightReadingActions(settings.lastHole)) {
  const { key } = settings
  const playable = new Set(actions.map(action => action.midi))
  const tonicMidi = exercisePitch(0, key).answer.midi
  const firstOctave = Math.floor((Math.min(...playable) - tonicMidi) / 12)
  const lastOctave = Math.floor((Math.max(...playable) - tonicMidi) / 12)
  const pitches = new Map<number, PracticePitch>()
  for (let step = firstOctave * 7; step < (lastOctave + 1) * 7; step++) {
    const pitch = exercisePitch(step, key)
    if (playable.has(pitch.answer.midi)) pitches.set(step, pitch)
  }
  return pitches
}

export function sightReadingRangeLabel(settings: SightReadingSettings) {
  const pitches = [...sightReadingPitches(settings).values()]
  const low = pitches[0]!.answer
  const high = pitches.at(-1)!.answer
  return `${low.name}${low.octave}–${high.name}${high.octave}`
}

/** Anchor letter or degree buttons to the octave containing the target. */
export function sightReadingButtonPitches(settings: SightReadingSettings, target: SightReadingAnswer, fixed: boolean) {
  const firstStep = fixed ? -'CDEFGAB'.indexOf(exercisePitch(0, settings.key).answer.name[0]!) : 0
  const targetStep = target.movableOctave * 7 + target.degree - 1 - firstStep
  const octave = Math.floor(targetStep / 7)
  return Array.from({ length: 7 }, (_, index) => exercisePitch(firstStep + octave * 7 + index, settings.key).answer.midi)
}

function connectionWeight(from: number, to: number) {
  return CONNECTION_WEIGHTS[Math.abs(from - to)] ?? .65
}

function chooseContour(limit: number, positions: number[], previous: number, random: () => number, weakness: Weakness) {
  const contours = CONTOURS.flatMap(contour => {
    const choices: Array<{ value: number[]; weight: number }> = []
    for (const shape of contour.shapes) {
      if (shape.length > limit) continue
      for (const direction of [1, -1]) {
        for (const start of positions) {
          const root = direction === 1 ? start : start - 4
          if (contour.value === 'arpeggio' && ![0, 3, 4].includes(mod(root, 7))) continue
          const notes = shape.map(offset => start + direction * offset)
          if (notes.every(note => positions.includes(note))) choices.push({ value: notes, weight: connectionWeight(previous, start) * notes.reduce((sum, note, index) => sum + weakness(index ? notes[index - 1]! : previous, note), 0) / notes.length })
        }
      }
    }
    return choices.length ? [{ choices, weight: contour.weight }] : []
  })
  return weightedPick(weightedPick(contours, random).choices, random).value
}

type Weakness = (from: number, to: number) => number
const neutralWeakness: Weakness = () => 1

function generateMelody(noteCount: number, positions: number[], random: () => number, continuous: boolean, preceding?: number, weakness: Weakness = neutralWeakness) {
  const low = positions[0]!
  const high = positions.at(-1)!
  const tonicNear = (step: number) => 7 * Math.max(Math.ceil(low / 7), Math.min(Math.floor(high / 7), Math.round(step / 7)))
  const center = tonicNear((low + high) / 2)
  const melody = [preceding === undefined
    ? pick([center, center + 2, center + 4].filter(step => positions.includes(step)), random)
    : weightedPick(positions.map(value => ({ value, weight: connectionWeight(preceding, value) * weakness(preceding, value) })), random).value]
  // Plan the stream before assigning bar lines, so a contour can start on any note.
  const contourStart = 1 + Math.floor(random() * (noteCount - 5))
  const endingStart = continuous ? noteCount : noteCount - 2
  while (melody.length < endingStart) {
    const index = melody.length
    const previous = melody.at(-1)!
    const limit = (index < contourStart ? contourStart : endingStart) - index
    if (limit >= 3 && (index === contourStart || random() < .24)) {
      melody.push(...chooseContour(limit, positions, previous, random, weakness))
    } else {
      melody.push(weightedPick(positions.map(value => ({ value, weight: connectionWeight(previous, value) * weakness(previous, value) })), random).value)
    }
  }
  if (!continuous) {
    const previous = melody.at(-1)!
    const tonic = tonicNear(previous)
    const approach = [tonic - 1, tonic + 1, tonic - 3, tonic + 4].filter(step => positions.includes(step))
    melody.push(weightedPick(approach.map(value => ({ value, weight: connectionWeight(previous, value) })), random).value, tonic)
  }
  return melody
}

function generateRhythms(selected: SightReadingSettings['rhythms'], random: () => number, continuous: boolean) {
  const options = SIGHT_READING_RHYTHMS.filter(option => selected.includes(option.value))
  const patterns: string[] = options.map(option => pick(option.patterns, random))
  if (selected.length === 1 && selected.includes('eighth')) {
    patterns.push(pick(['*^ * *', '* *^ *', '* * *^', '*^ (* *) *'], random))
  }
  while (patterns.length < MEASURE_COUNT - (continuous ? 0 : 1)) {
    patterns.push(options.length && random() < .55 ? pick(pick(options, random).patterns, random) : QUARTER_MEASURE)
  }
  if (options.length) {
    for (let index = patterns.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1))
      const pattern = patterns[index]!
      patterns[index] = patterns[other]!
      patterns[other] = pattern
    }
  }
  if (!continuous) patterns.push(QUARTER_MEASURE)
  if (!selected.includes('tie')) return patterns

  // Tie adjacent notes, including tuplet notes and notes across bar lines.
  // Each generated batch still ends with a complete tie.
  const events: Array<{ measure: number; start: number; end: number }> = []
  for (const [measure, pattern] of patterns.entries()) {
    for (const match of pattern.matchAll(/\*[\^.]*/g)) {
      const start = match.index
      events.push({ measure, start, end: start + match[0].length })
    }
  }
  const candidates = events.slice(0, -1).map((event, index) => ({ event, next: events[index + 1]! }))
  const crossing = candidates.filter(({ event, next }) => event.measure !== next.measure)
  const internal = candidates.filter(({ event, next }) => event.measure === next.measure)
  const tied = new Set([pick(crossing, random), pick(internal, random)])
  for (const [index, candidate] of candidates.entries()) {
    if (tied.has(candidate) || random() >= .1) continue
    const before = candidates[index - 1]
    const after = candidates[index + 1]
    const beforeTwo = candidates[index - 2]
    const afterTwo = candidates[index + 2]
    if ((before && after && tied.has(before) && tied.has(after))
      || (before && beforeTwo && tied.has(before) && tied.has(beforeTwo))
      || (after && afterTwo && tied.has(after) && tied.has(afterTwo))) continue
    tied.add(candidate)
  }
  const edits = patterns.map(() => [] as Array<{ position: number; text: string; replace?: boolean }>)
  for (const { event, next } of tied) {
    edits[event.measure]!.push({ position: event.end, text: '~' })
    edits[next.measure]!.push({ position: next.start, text: '=', replace: true })
  }
  return patterns.map((pattern, measure) => {
    for (const edit of edits[measure]!.sort((a, b) => b.position - a.position)) {
      pattern = pattern.slice(0, edit.position) + edit.text + pattern.slice(edit.position + (edit.replace ? 1 : 0))
    }
    return pattern
  })
}

export function createRhythmExercise(settings: SightReadingSettings, continuous: boolean, meter: Meter = '4/4') {
  const basic = ['* *', '(* *) *', '* (* *)', '*^', '* 0']
  const intermediate = ['*. (*)', '(0 *) *', '(*) * (*)']
  const advanced = ['((* 0 0 *)) *', '([* * *:2]) *', '(*~ *) ((* * * *))']
  const required = ['* 0', '*^', '(* *) *']
  const pool = [...basic]
  if (settings.rhythms.includes('dotted')) {
    required.push(...intermediate)
    pool.push(...intermediate)
  }
  if (settings.rhythms.includes('sixteenth')) {
    required.splice(2, 1, ...advanced)
    pool.push(...advanced)
  }
  return () => {
    const random = Math.random
    const phrases = [...required]
    while (phrases.length < MEASURE_COUNT) phrases.push(pick(pool, random))
    for (let i = phrases.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      const tmp = phrases[j]!
      phrases[j] = phrases[i]!
      phrases[i] = tmp
    }
    const first = phrases.findIndex(value => value.startsWith('*'))
    const opening = phrases[first]!
    phrases[first] = phrases[0]!
    phrases[0] = opening
    const answers: SightReadingAnswer[] = []
    const { answer, token } = exercisePitch(6, 'C')
    const measures = phrases.map(phrase => {
      let pattern = phrase
      if (meter === '4/4') pattern += ' ' + pick(pool, random)
      if (meter === '3/4') pattern += ' ' + pick(['*', '(* *)'], random)
      if (meter === '6/8') pattern = pick(['(* *) ', '* '], random) + pattern
      return pattern.replace(/\*~ \*|\*|0/g, marker => {
        answers.push(marker === '0' ? { ...answer, midi: 0 } : answer)
        return marker === '0' ? '0' : marker === '*~ *' ? token + '~ ' + token : token
      })
    })
    return { meter, source: `{key=C} {${meter}}\nN: ${measures.join(' | ')} ${continuous ? '|' : '|||'}`, answers }
  }
}

export function generateSightReadingRound(settings: SightReadingSettings, random = Math.random, weakness: Weakness = neutralWeakness): SightReadingRound {
  return generateExercise(settings, random, undefined, weakness)
}

export function createSightReadingStream(settings: SightReadingSettings, random = Math.random, getWeakness: () => Weakness = () => neutralWeakness) {
  const continuation: { previous?: number } = {}
  return () => generateExercise(settings, random, continuation, getWeakness())
}

function generateExercise(settings: SightReadingSettings, random: () => number, continuation?: { previous?: number }, weakness: Weakness = neutralWeakness): SightReadingRound {
  const pitches = sightReadingPitches(settings)
  const rhythms = generateRhythms(settings.rhythms, random, continuation !== undefined)
  const noteCount = rhythms.reduce((count, rhythm) => count + rhythm.split('*').length - 1, 0)
  const melody = generateMelody(noteCount, [...pitches.keys()], random, continuation !== undefined, continuation?.previous, weakness)
  if (continuation) continuation.previous = melody.at(-1)
  const answers: SightReadingAnswer[] = []
  let previousToken = ''
  const measures = rhythms.map(rhythm => {
    return rhythm.replace(/[*=]/g, marker => {
      // A tied continuation reuses the written pitch without consuming an attack.
      if (marker === '=') return previousToken
      const { token, answer } = pitches.get(melody[answers.length]!)!
      previousToken = token
      answers.push(answer)
      return token
    })
  })
  return { source: `{key=${settings.key}} {4/4}\nN: ${measures.join(' | ')} ${continuation ? '|' : '|||'}`, answers }
}

export function matchesSightReadingPitch(pitch: number, expected: number, matchOctave = true) {
  return matchOctave ? pitch === expected : mod(pitch, 12) === mod(expected, 12)
}

export function startTimedSightReading(notes: readonly PerformanceNote[], bpm: number, startedAt: number, continuous = false, matchOctave = true, observer?: TimedPracticeObserver, rhythm = false) {
  const millisecondsPerBeat = 60_000 / bpm
  const earlyWindow = millisecondsPerBeat / 4
  const windows: Array<{ pitch: number; start: number; end: number }> = []
  let offset = 0
  let endTime = startedAt
  let progress: SightReadingProgress = { index: 0, errors: 0, missed: [] }
  if (rhythm) progress.rhythm = true
  const windowAt = (index: number) => windows[index - offset]
  function append(notes: readonly PerformanceNote[], now: number) {
    if (!notes.length) return
    const anchor = progress.index === offset + windows.length ? Math.max(endTime, now) : endTime
    for (const { start, end, pitch } of notes) windows.push({ pitch, start: anchor + start * millisecondsPerBeat, end: anchor + end * millisecondsPerBeat })
    endTime = windows.at(-1)!.end
  }
  append(notes, startedAt)
  const tolerance = (note: { start: number; end: number }) =>
    Math.min(180, (note.end - note.start) * .45)

  // The deadline for tapping is independent of the cursor leaving this note.
  function advance(now: number) {
    advanceCursor(now)
    const { index, accepted, missed, errors } = progress
    const current = windowAt(index)
    if (rhythm && current && current.pitch !== 0 && !accepted && missed.at(-1) !== index && now > current.start + tolerance(current)) {
      observer?.complete(index, current.start + tolerance(current))
      progress = { ...progress, missed: [...missed, index], errors: errors + 1, timingIndex: index, timing: '漏拍' }
    }
    return progress
  }
  function advanceCursor(now: number) {
    let { index, accepted } = progress
    const current = windowAt(index)
    if (!current || now < current.end) return progress
    const missed = [...progress.missed]
    let errors = progress.errors
    do {
      const slot = windowAt(index)!
      if (rhythm && slot.pitch === 0 && missed.at(-1) !== index) {
        accepted = true
        observer?.attempt(index, 0, slot.end, slot.start, true)
      }
      if (missed.at(-1) !== index) observer?.complete(index, windowAt(index)!.end)
      if (!accepted && missed.at(-1) !== index) { missed.push(index); errors++ }
      index++
      accepted = index === progress.index + 1 ? progress.acceptedNext : undefined
    } while (windowAt(index) && now >= windowAt(index)!.end)
    progress = { index, missed, errors, accepted, rhythm, timingIndex: accepted ? index : undefined, timing: accepted ? progress.timing : errors > progress.errors ? '漏拍' : undefined,
      finishedAt: !continuous && !windowAt(index) ? endTime : undefined }
    return progress
  }
  function earlyPitch(now: number) {
    const current = windowAt(progress.index)
    const next = windowAt(progress.index + 1)
    if (progress.accepted && next && current && !matchesSightReadingPitch(current.pitch, next.pitch, matchOctave) &&
      now >= next.start - earlyWindow && now < next.start) return next.pitch
  }
  return {
    get progress() { return progress },
    advance,
    earlyPitch,
    checkpoint(now: number) { return advance(now) },
    append,
    discardBefore(index: number) {
      windows.splice(0, index - offset)
      offset = index
      progress = { ...progress, missed: progress.missed.filter(missed => missed >= index) }
      return progress
    },
    tap(now: number) {
      advance(now)
      const current = windowAt(progress.index)
      if (!current) return progress
      const next = windowAt(progress.index + 1)
      const ahead = next && next.pitch !== 0 && (current.pitch === 0
        ? now >= next.start - Math.min(tolerance(next), tolerance(current))
        : progress.accepted || next.start - now < now - current.start)
      if (current.pitch === 0 && !ahead) {
        if (progress.missed.at(-1) !== progress.index) {
          observer?.complete(progress.index, now)
          progress = { ...progress, missed: [...progress.missed, progress.index], errors: progress.errors + 1,
            timing: '误拍', timingIndex: progress.index }
        }
        return progress
      }
      const timingIndex = progress.index + Number(Boolean(ahead))
      const target = ahead ? next : current
      const limit = Math.min(tolerance(target), tolerance(current))
      const delta = now - target.start
      if (Math.abs(delta) > limit) {
        progress = { ...progress, timingIndex, timing: delta < 0 ? '过早' : '过晚' }
      } else if (ahead ? !progress.acceptedNext : !progress.accepted) {
        observer?.attempt(timingIndex, target.pitch, now, target.start, true)
        const timing = Math.abs(delta) <= limit * 80 / 180 ? '精准' : delta < 0 ? '稍早' : '稍晚'
        progress = { ...progress, timingIndex, timing, ...(ahead ? { acceptedNext: true } : { accepted: true }) }
      }
      return progress
    },
    answer(pitch: number, now: number) {
      advance(now)
      const current = windowAt(progress.index)
      if (!current || now < current.start) return progress
      if (!progress.accepted) {
        observer?.attempt(progress.index, pitch, now, current.start, matchesSightReadingPitch(pitch, current.pitch, matchOctave))
        if (matchesSightReadingPitch(pitch, current.pitch, matchOctave)) progress = { ...progress, accepted: true, rejected: undefined }
        else if (pitch !== progress.rejected) progress = { ...progress, rejected: pitch }
      } else if (!progress.acceptedNext) {
        const early = earlyPitch(now)
        if (early !== undefined && matchesSightReadingPitch(pitch, early, matchOctave)) {
          observer?.attempt(progress.index + 1, pitch, now, windowAt(progress.index + 1)!.start, true)
          progress = { ...progress, acceptedNext: true }
        }
      }
      return progress
    },
    fraction(now: number) {
      const window = windowAt(progress.index)
      if (!window) return 0
      return Math.max(0, Math.min(1, (now - window.start) / (window.end - window.start)))
    },
  }
}

export function scoreSightReading(noteCount: number, errors: number, elapsedMs: number, tempo: SightReadingSettings['tempo'] = 'free') {
  const errorRate = errors / noteCount
  const secondsPerNote = elapsedMs / 1000 / noteCount
  const maximum = tempo === 'free' ? 80 + 20 * Math.min(1, 2 / secondsPerNote) : 100
  return { score: Math.round((1 - errorRate) * maximum), errorRate, secondsPerNote }
}
