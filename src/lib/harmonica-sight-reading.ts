import { m3nPitch, parseKey } from '@m3n/notation'
import { harmonicaLayout, isScaleTone, movableDegree } from './harmonica-scales'
import { displaySightReadingPitch, type SightReadingAnswer } from './sight-reading'
import { keyPitchClass } from './transpose-key'

export type SightReadingLabelMode = 'movable' | 'fixed'
export const SIGHT_READING_HOLES = [1, 2, 3, 4, 5, 6, 7, 8] as const
const eightHoles = harmonicaLayout().filter(action => action.hole <= 8)
const PITCH_ACCIDENTALS: Record<string, readonly [mark: string, semitones: number]> = {
  s: ['♯', 1], f: ['♭', -1], n: ['♮', 0], ss: ['𝄪', 2], x: ['𝄪', 2], ff: ['𝄫', -2],
}

function writtenPitch(answer: SightReadingAnswer, key: string) {
  const { pname, accidGes } = m3nPitch(`${answer.degree}${answer.accidental}`, key)
  const [mark, semitones] = PITCH_ACCIDENTALS[accidGes ?? ''] ?? ['', 0]
  return { name: pname.toUpperCase() + mark, semitones }
}

export function sightReadingAnswerLabel(answer: SightReadingAnswer, key: string, labelMode: SightReadingLabelMode) {
  return labelMode === 'fixed' ? writtenPitch(answer, key).name : `${displaySightReadingPitch(answer.accidental)}${answer.degree}`
}

export function sightReadingHarmonicaNotes(key: string, labelMode: SightReadingLabelMode = 'movable') {
  // A natural minor and its relative major share the same notes and movable-do numbers.
  const relativeMajor = (keyPitchClass(key) + (parseKey(key).mode === 'm' ? 3 : 0)) % 12
  return eightHoles.filter(action => isScaleTone(action.midi, relativeMajor)).map(action => {
    const { degree, octave } = movableDegree(action.midi, relativeMajor)
    const pitch = { degree: Number(degree), accidental: '' as const }
    if (labelMode === 'movable') return { ...action, degree: pitch.degree, octave, label: degree }
    const { name, semitones } = writtenPitch(pitch, key)
    // Subtract the written alteration before finding the octave, including B♯ and C♭.
    return { ...action, degree: pitch.degree, octave: Math.floor((action.midi - semitones) / 12) - 5, label: name }
  })
}
