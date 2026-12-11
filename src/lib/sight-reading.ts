import { m3nPitch } from '@m3n/notation'

export const SIGHT_READING_KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'] as const

export const SIGHT_READING_LEDGER_LINES = [0, 1, 2, 3] as const

const CONTOURS = [
  { value: 'scale', weight: 6, shapes: [[0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 1, 0]] },
  { value: 'thirds', weight: 3, shapes: [[0, 2, 1], [0, 2, 0], [0, 2, 1, 3], [0, 2, 1, 3, 2]] },
  { value: 'arpeggio', weight: 2, shapes: [[0, 2, 4], [0, 2, 4, 2], [0, 2, 4, 2, 0]] },
  { value: 'fifths', weight: 1, shapes: [[0, 4, 3], [0, 4, 0], [0, 4, 3, 2]] },
] as const

export type SightReadingSettings = {
  key: (typeof SIGHT_READING_KEYS)[number]
  ledgerLines: (typeof SIGHT_READING_LEDGER_LINES)[number]
  complexRhythm: boolean
  accidentals: boolean
}
export const DEFAULT_SIGHT_READING_SETTINGS: SightReadingSettings = {
  key: 'C', ledgerLines: 1, complexRhythm: false, accidentals: false,
}

export type AnswerAccidental = '' | '#' | 'b'
export type SightReadingAnswer = { degree: number; accidental: AnswerAccidental; midi: number; name: string; octave: number; movableOctave: number }
export type SightReadingRound = { source: string; answers: SightReadingAnswer[] }

const SIMPLE_RHYTHMS = ['* * * *', '*^ * *', '* * *^']
const COMPLEX_RHYTHMS = ['(* *) * (* *) *', '(*. (*)) * * *', '((* * * *)) * * *', '(* *) 0 * (* *)']
const CONNECTION_WEIGHTS = [3, 8, 4, 2, 1]
const MEASURE_COUNT = 8
const NATURAL_SEMITONES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const PITCH_ACCIDENTALS: Record<string, readonly [mark: string, semitones: number]> = {
  s: ['♯', 1], f: ['♭', -1], n: ['♮', 0], ss: ['𝄪', 2], x: ['𝄪', 2], ff: ['𝄫', -2],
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

function trebleRange(key: string, ledgerLines: number) {
  const pitch = m3nPitch('1', key)
  const tonic = pitch.oct * 7 + 'cdefgab'.indexOf(pitch.pname)
  const bottomLine = 4 * 7 + 2 // E4
  const topLine = 5 * 7 + 3 // F5
  const center = (bottomLine + topLine) / 2
  const octaveShift = Math.round((center - tonic) / 7)
  const reference = tonic + 7 * octaveShift
  return {
    key: octaveShift ? `${key}${4 + octaveShift}` : key,
    low: bottomLine - 2 * ledgerLines - reference,
    high: topLine + 2 * ledgerLines - reference,
  }
}

function exercisePitch(step: number, anchoredKey: string, key: string, accidental: AnswerAccidental) {
  const { degree, suffix } = pitchInfo(step)
  const token = `${degree}${accidental}${suffix}`
  const { pname, oct, accidGes } = m3nPitch(token, anchoredKey)
  const [mark, semitones] = PITCH_ACCIDENTALS[accidGes ?? ''] ?? ['', 0]
  const midi = 12 * (oct + 1) + NATURAL_SEMITONES[pname]! + semitones
  const answer: SightReadingAnswer = { degree, accidental, midi, name: pname.toUpperCase() + mark, octave: oct,
    movableOctave: oct - m3nPitch(String(degree), key).oct }
  return { token, suffix, answer }
}

export function sightReadingRangePitches(settings: SightReadingSettings, accidental: AnswerAccidental) {
  const { key, low, high } = trebleRange(settings.key, settings.ledgerLines)
  return Array.from({ length: high - low + 1 }, (_, index) => exercisePitch(low + index, key, settings.key, accidental).answer)
}

function connectionWeight(from: number, to: number) {
  return CONNECTION_WEIGHTS[Math.abs(from - to)] ?? .3
}

function chooseContour(limit: number, positions: number[], previous: number, random: () => number) {
  const contour = weightedPick(CONTOURS, random)
  const choices: Array<{ value: number[]; weight: number }> = []
  for (const shape of contour.shapes) {
    if (shape.length > limit) continue
    for (const direction of [1, -1]) {
      for (const start of positions) {
        const root = direction === 1 ? start : start - 4
        if (contour.value === 'arpeggio' && ![0, 3, 4].includes(mod(root, 7))) continue
        const notes = shape.map(offset => start + direction * offset)
        if (notes.some(note => !positions.includes(note))) continue
        choices.push({ value: notes, weight: connectionWeight(previous, start) })
      }
    }
  }
  return weightedPick(choices, random).value
}

function generateMelody(noteCount: number, low: number, high: number, random: () => number) {
  const positions = Array.from({ length: high - low + 1 }, (_, index) => low + index)
  const melody = [pick([0, 2, 4].filter(step => positions.includes(step)), random)]
  // Plan the stream before assigning bar lines, so a contour can start on any note.
  const contourStart = 1 + Math.floor(random() * (noteCount - 5))
  const endingStart = noteCount - 2
  while (melody.length < endingStart) {
    const index = melody.length
    const previous = melody.at(-1)!
    const limit = (index < contourStart ? contourStart : endingStart) - index
    if (limit >= 3 && (index === contourStart || random() < .24)) {
      melody.push(...chooseContour(limit, positions, previous, random))
    } else {
      melody.push(weightedPick(positions.map(value => ({ value, weight: connectionWeight(previous, value) })), random).value)
    }
  }
  const previous = melody.at(-1)!
  const nearestOctave = Math.round(previous / 7)
  const tonic = 7 * Math.max(Math.ceil(low / 7), Math.min(Math.floor(high / 7), nearestOctave))
  const approach = [tonic - 1, tonic + 1, tonic - 3, tonic + 4].filter(step => positions.includes(step))
  melody.push(weightedPick(approach.map(value => ({ value, weight: connectionWeight(previous, value) })), random).value, tonic)
  return melody
}

function chooseAlteration(steps: number[], key: string, random: () => number) {
  // The semitone gaps from one scale step to the next, beginning at the tonic.
  const gaps = [2, 2, 1, 2, 2, 2, 1]
  const candidates = steps.flatMap((step, index) => {
    if (index === 0 || index === steps.length - 1) return []
    const next = steps[index + 1]!
    const distance = Math.abs(next - step)
    if (distance === 0 || (distance === 1 && gaps[mod(Math.min(step, next), 7)] !== 2)) return []
    const accidental: AnswerAccidental = next > step ? '#' : 'b'
    const { degree, suffix } = pitchInfo(step)
    const { accid } = m3nPitch(`${degree}${accidental}${suffix}`, key)
    return [{ index, accidental, distance, double: accid === 'x' || accid === 'ff' }]
  })
  const simple = candidates.filter(candidate => !candidate.double)
  const choices = simple.length ? simple : candidates
  const closest = Math.min(...choices.map(candidate => candidate.distance))
  return pick(choices.filter(candidate => candidate.distance === closest), random)
}

export function generateSightReadingRound(settings: SightReadingSettings, random = Math.random): SightReadingRound {
  const { key, low, high } = trebleRange(settings.key, settings.ledgerLines)
  const enrichedMeasure = settings.complexRhythm ? Math.floor(random() * (MEASURE_COUNT - 1)) : -1
  const rhythms = Array.from({ length: MEASURE_COUNT }, (_, index) => {
    if (index === MEASURE_COUNT - 1) return '* * * *'
    const complex = settings.complexRhythm && (index === enrichedMeasure || random() < .55)
    return pick(complex ? COMPLEX_RHYTHMS : SIMPLE_RHYTHMS, random)
  })

  const noteCount = rhythms.reduce((count, rhythm) => count + rhythm.split('*').length - 1, 0)
  const melody = generateMelody(noteCount, low, high, random)
  const altered = settings.accidentals ? chooseAlteration(melody, key, random) : undefined
  const answers: SightReadingAnswer[] = []
  const measures = rhythms.map(rhythm => {
    let changedStep: number | undefined
    return rhythm.replaceAll('*', () => {
      const step = melody[answers.length]!
      const accidental = altered?.index === answers.length ? altered.accidental : ''
      const { token, suffix, answer } = exercisePitch(step, key, settings.key, accidental)
      answers.push(answer)
      if (accidental) {
        changedStep = step
        return token
      }
      const restore = changedStep === step
      if (restore) changedStep = undefined
      return restore ? `${answer.degree}=${suffix}` : token
    })
  })
  return { source: `{key=${key}} {4/4}\nN: ${measures.join(' | ')} |||`, answers }
}

export function scoreSightReading(noteCount: number, errors: number, elapsedMs: number) {
  const errorRate = errors / (noteCount + errors)
  const secondsPerNote = elapsedMs / 1000 / noteCount
  const speed = Math.min(1, 2 / secondsPerNote)
  return { score: Math.round((1 - errorRate) * (80 + 20 * speed)), errorRate, secondsPerNote }
}
