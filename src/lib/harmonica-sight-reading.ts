import type { HarmonicaAction } from './harmonica-scales'
import { sightReadingActions, sightReadingPitches, type SightReadingAnswer, type SightReadingSettings } from './sight-reading'

export const SIGHT_READING_LABEL_MODES = [
  { value: 'degree', label: '音级（123）' },
  { value: 'pitch', label: '音名（CDE）' },
  { value: 'movable-solfege', label: '首调唱名（do re mi）' },
  { value: 'fixed-solfege', label: '固定调唱名（do re mi）' },
] as const
export type SightReadingLabelMode = (typeof SIGHT_READING_LABEL_MODES)[number]['value']
const solfege = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si']

export function isFixedSightReadingLabel(mode: SightReadingLabelMode) {
  return mode === 'pitch' || mode === 'fixed-solfege'
}

export type SightReadingHoleNote = HarmonicaAction & { answer: SightReadingAnswer }
export type SightReadingHarmonica = {
  holes: number[]
  notes: SightReadingHoleNote[]
}

export function sightReadingAnswerLabel(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  if (labelMode === 'degree') return (answer.accidental ?? '') + answer.degree
  if (labelMode === 'pitch') return answer.name
  if (labelMode === 'movable-solfege') return (answer.accidental ?? '') + solfege[answer.degree - 1]!
  return solfege['CDEFGAB'.indexOf(answer.name[0]!)] + answer.name.slice(1)
}

export function sightReadingAnswerOctave(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  return isFixedSightReadingLabel(labelMode) ? answer.octave - 4 : answer.movableOctave
}

export function sightReadingSequentialLabels(labelMode: SightReadingLabelMode) {
  const labels = labelMode === 'pitch' ? [...'CDEFGAB'] : labelMode === 'degree' ? [...'1234567'] : solfege
  return [...labels]
}

export function sightReadingHarmonica(settings: SightReadingSettings): SightReadingHarmonica {
  const actions = sightReadingActions(settings.lastHole)
  const answers = new Map([...sightReadingPitches(settings, actions).values()].map(({ answer }) => [answer.midi, answer]))
  return {
    holes: Array.from({ length: settings.lastHole }, (_, index) => index + 1),
    notes: actions.flatMap(action => {
      const answer = answers.get(action.midi)
      return answer ? [{ ...action, answer }] : []
    }),
  }
}
