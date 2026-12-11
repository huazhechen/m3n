import { parseKey } from '@m3n/notation'
import { harmonicaLayout, isScaleTone, movableDegree } from './harmonica-scales'
import { keyPitchClass } from './transpose-key'

export const SIGHT_READING_HOLE_GROUPS = [[1, 2, 3, 4], [5, 6, 7, 8]] as const
const eightHoles = harmonicaLayout().filter(action => action.hole <= 8)

export function sightReadingHarmonicaNotes(key: string) {
  // A natural minor and its relative major share the same notes and movable-do numbers.
  const relativeMajor = (keyPitchClass(key) + (parseKey(key).mode === 'm' ? 3 : 0)) % 12
  return eightHoles.filter(action => isScaleTone(action.midi, relativeMajor)).map(action => {
    const { degree, octave } = movableDegree(action.midi, relativeMajor)
    return { ...action, degree: Number(degree), octave }
  })
}
