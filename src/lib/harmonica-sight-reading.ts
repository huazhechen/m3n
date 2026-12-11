import { m3nPitch } from '@m3n/notation'
import { harmonicaLayout, isScaleTone, movableDegree } from './harmonica-scales'
import { displaySightReadingPitch, type SightReadingAnswer, type SightReadingSettings } from './sight-reading'
import { keyPitchClass } from './transpose-key'

export type SightReadingLabelMode = 'movable' | 'fixed'
export const SIGHT_READING_HOLES = [4, 5, 6, 7, 8, 9] as const
const practiceActions = harmonicaLayout().filter(action => SIGHT_READING_HOLES.some(hole => hole === action.hole))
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

export function sightReadingHarmonicaNotes(key: SightReadingSettings['key'], labelMode: SightReadingLabelMode = 'movable') {
  const tonic = keyPitchClass(key)
  return practiceActions.filter(action => isScaleTone(action.midi, tonic)).map(action => {
    const { degree, octave } = movableDegree(action.midi, tonic)
    const pitch = { degree: Number(degree), accidental: '' as const }
    if (labelMode === 'movable') return { ...action, degree: pitch.degree, octave, label: degree }
    const { name, semitones } = writtenPitch(pitch, key)
    // Subtract the written alteration before finding the octave, including B♯ and C♭.
    return { ...action, degree: pitch.degree, octave: Math.floor((action.midi - semitones) / 12) - 5, label: name }
  })
}
