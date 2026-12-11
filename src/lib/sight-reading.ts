import { m3nPitch, parseKey } from '@m3n/notation'

export const SIGHT_READING_KEYS = {
  major: ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'],
  minor: ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm'],
}

export const SIGHT_READING_LEDGER_LINES = [0, 1, 2, 3] as const

const CONTOURS = {
  scale: [[0, 1, 2, 3, 4, 3, 2], [0, 1, 2, 1, 0, -1, -2]],
  thirds: [[0, 2, 1, 3, 2, 4, 3], [0, 2, 0, 1, 3, 1, 2]],
  fifths: [[0, 4, 3, 2, 1, 0, 1], [0, 4, 0, 1, 2, 3, 4]],
  arpeggio: [[0, 2, 4, 2, 0, 2, 4], [0, 2, 4, 0, 4, 2, 0]],
}
type Contour = keyof typeof CONTOURS

export type SightReadingSettings = {
  key: string
  ledgerLines: (typeof SIGHT_READING_LEDGER_LINES)[number]
  complexRhythm: boolean
  accidentals: boolean
}
export const DEFAULT_SIGHT_READING_SETTINGS: SightReadingSettings = {
  key: 'C', ledgerLines: 1, complexRhythm: false, accidentals: false,
}

export type AnswerAccidental = '' | '#' | 'b'
export type SightReadingAnswer = { degree: number; accidental: AnswerAccidental }
export type SightReadingRound = { source: string; answers: SightReadingAnswer[] }

const SIMPLE_RHYTHMS = ['* * * *', '*^ * *', '* * *^']
const COMPLEX_RHYTHMS = ['(* *) * (* *) *', '(*. (*)) * * *', '((* * * *)) * * *', '(* *) 0 * (* *)']
const PATTERNS = Object.keys(CONTOURS) as Contour[]
const mod = (value: number, divisor: number) => (value % divisor + divisor) % divisor
const pick = <T,>(choices: readonly T[], random: () => number) => choices[Math.floor(random() * choices.length)]!

export function displaySightReadingPitch(value: string) {
  return value.replaceAll('#', '♯').replaceAll('b', '♭')
}

export function sightReadingKeyLabel(key: string) {
  const { tonic, mode } = parseKey(key)
  return `${displaySightReadingPitch(tonic)} ${mode === 'm' ? '小调' : '大调'}`
}

function pitchInfo(step: number, minor: boolean) {
  // In the project's movable-do convention, the minor tonic is 6.
  const relativeMajorStep = step + (minor ? 5 : 0)
  const octave = Math.floor(relativeMajorStep / 7)
  return { degree: mod(relativeMajorStep, 7) + 1, suffix: (octave < 0 ? 'd' : 'e').repeat(Math.abs(octave)) }
}

function trebleRange(key: string, ledgerLines: number, minor: boolean) {
  const pitch = m3nPitch(minor ? '6' : '1', key)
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

function chooseMelody(count: number, contour: Contour, low: number, high: number, previous: number, random: () => number, tonic?: number) {
  const choices: Array<{ notes: number[]; weight: number }> = []
  for (const shape of CONTOURS[contour]) {
    const phrase = shape.slice(0, count)
    for (const direction of [1, -1]) {
      for (let start = low; start <= high; start++) {
        // Root-position and reversed I, IV and V triads supply the arpeggios.
        const root = direction === 1 ? start : start - 4
        if (contour === 'arpeggio' && ![0, 3, 4].includes(mod(root, 7))) continue
        const notes = phrase.map(offset => start + direction * offset)
        if (notes.some(note => note < low || note > high)) continue
        const endingDistance = tonic === undefined ? 1 : Math.abs(notes.at(-1)! - tonic)
        if (endingDistance === 0 || endingDistance > 4) continue
        const distance = Math.abs(start - previous)
        const weight = (distance === 1 ? 5 : distance <= 2 ? 4 : distance <= 4 ? 2 : 1)
          * ([0, 2, 4].includes(mod(start, 7)) ? 2 : 1)
          * (endingDistance === 1 ? 2 : 1)
        choices.push({ notes, weight })
      }
    }
  }

  let selected = random() * choices.reduce((sum, choice) => sum + choice.weight, 0)
  for (const choice of choices) {
    selected -= choice.weight
    if (selected < 0) return choice.notes
  }
  return choices.at(-1)!.notes
}

function chooseAlteration(melody: number[][], key: string, minor: boolean, random: () => number) {
  const steps = melody.flat()
  // The semitone gaps from one scale step to the next, beginning at the tonic.
  const gaps = minor ? [2, 1, 2, 2, 1, 2, 2] : [2, 2, 1, 2, 2, 2, 1]
  const candidates = steps.flatMap((step, index) => {
    if (index === 0 || index === steps.length - 1) return []
    const next = steps[index + 1]!
    const distance = Math.abs(next - step)
    if (distance === 0 || (distance === 1 && gaps[mod(Math.min(step, next), 7)] !== 2)) return []
    const accidental: AnswerAccidental = next > step ? '#' : 'b'
    const { degree, suffix } = pitchInfo(step, minor)
    const { accid } = m3nPitch(`${degree}${accidental}${suffix}`, key)
    return [{ index, accidental, distance, double: accid === 'x' || accid === 'ff' }]
  })
  const simple = candidates.filter(candidate => !candidate.double)
  const choices = simple.length ? simple : candidates
  const closest = Math.min(...choices.map(candidate => candidate.distance))
  return pick(choices.filter(candidate => candidate.distance === closest), random)
}

export function generateSightReadingRound(settings: SightReadingSettings, random = Math.random): SightReadingRound {
  const minor = parseKey(settings.key).mode === 'm'
  const { key, low, high } = trebleRange(settings.key, settings.ledgerLines, minor)
  const enrichedMeasure = settings.complexRhythm ? Math.floor(random() * 3) : -1
  const rhythms = Array.from({ length: 4 }, (_, index) => {
    if (index === 3) return '* * * *'
    const complex = settings.complexRhythm && (index === enrichedMeasure || random() < .55)
    return pick(complex ? COMPLEX_RHYTHMS : SIMPLE_RHYTHMS, random)
  })

  const remainingPatterns = [...PATTERNS]
  let previous = pick([0, 2, 4], random)
  const melody = rhythms.map((rhythm, index) => {
    const count = rhythm.split('*').length - 1
    const contour = remainingPatterns.splice(Math.floor(random() * remainingPatterns.length), 1)[0]!
    if (index === 3) {
      const nearestOctave = Math.round(previous / 7)
      const tonic = 7 * Math.max(Math.ceil(low / 7), Math.min(Math.floor(high / 7), nearestOctave))
      return [...chooseMelody(count - 1, contour, low, high, previous, random, tonic), tonic]
    }
    const phrase = chooseMelody(count, contour, low, high, previous, random)
    previous = phrase.at(-1)!
    return phrase
  })

  const altered = settings.accidentals ? chooseAlteration(melody, key, minor, random) : undefined
  const answers: SightReadingAnswer[] = []
  const measures = rhythms.map((rhythm, index) => {
    const positions = melody[index]!.values()
    let changedStep: number | undefined
    return rhythm.replaceAll('*', () => {
      const step = positions.next().value!
      const { degree, suffix } = pitchInfo(step, minor)
      const accidental = altered?.index === answers.length ? altered.accidental : ''
      answers.push({ degree, accidental })
      if (accidental) {
        changedStep = step
        return `${degree}${accidental}${suffix}`
      }
      const restore = changedStep === step
      if (restore) changedStep = undefined
      return `${degree}${restore ? '=' : ''}${suffix}`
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
