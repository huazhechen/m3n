import type { SightReadingAnswer } from './sight-reading'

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

export function sightReadingAnswerLabel(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  if (labelMode === 'degree') return (answer.accidental ?? '') + answer.degree
  if (labelMode === 'pitch') return answer.name
  if (labelMode === 'movable-solfege') return (answer.accidental ?? '') + solfege[answer.degree - 1]!
  return solfege['CDEFGAB'.indexOf(answer.name[0]!)] + answer.name.slice(1)
}

export function sightReadingSequentialLabels(labelMode: SightReadingLabelMode) {
  const labels = labelMode === 'pitch' ? [...'CDEFGAB'] : labelMode === 'degree' ? [...'1234567'] : solfege
  return [...labels]
}

