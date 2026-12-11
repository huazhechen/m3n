import { harmonicaLayout, type HarmonicaAction } from './harmonica-scales'
import { displaySightReadingPitch, sightReadingRangePitches, type AnswerAccidental, type SightReadingAnswer, type SightReadingSettings } from './sight-reading'

export type SightReadingLabelMode = 'movable' | 'fixed'
const STANDARD_HOLES = 12
const EXTENDED_HOLES = 16
const standard = harmonicaLayout()
const extended = [
  ...standard.filter(action => action.hole <= 4).map(action => ({ ...action, midi: action.midi - 12 })),
  ...standard.map(action => ({ ...action, hole: action.hole + 4 })),
]

export type SightReadingHoleNote = HarmonicaAction & { answer: SightReadingAnswer }
export type SightReadingHarmonica = {
  instrument: number
  holes: number[]
  notes: Record<AnswerAccidental, SightReadingHoleNote[]>
}

export function sightReadingAnswerLabel(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  return labelMode === 'fixed' ? answer.name : `${displaySightReadingPitch(answer.accidental)}${answer.degree}`
}

export function sightReadingAnswerOctave(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  return labelMode === 'fixed' ? answer.octave - 4 : answer.movableOctave
}

function smallestHoleRange(actions: HarmonicaAction[], instrument: number, required: Set<number>) {
  const supported = new Set(actions.map(action => action.midi))
  if ([...required].some(midi => !supported.has(midi))) return undefined

  for (let length = 1; length <= instrument; length++) {
    for (let first = 1; first + length - 1 <= instrument; first++) {
      const window = actions.filter(action => action.hole >= first && action.hole < first + length)
      const pitches = new Set(window.map(action => action.midi))
      if ([...required].every(midi => pitches.has(midi))) return { first, length, actions: window }
    }
  }
}

export function sightReadingHarmonica(settings: SightReadingSettings): SightReadingHarmonica {
  const pitches = {
    '': sightReadingRangePitches(settings, ''),
    '#': settings.accidentals ? sightReadingRangePitches(settings, '#') : [],
    b: settings.accidentals ? sightReadingRangePitches(settings, 'b') : [],
  }
  const required = new Set(Object.values(pitches).flatMap(notes => notes.map(note => note.midi)))
  const standardRange = smallestHoleRange(standard, STANDARD_HOLES, required)
  const instrument = standardRange ? STANDARD_HOLES : EXTENDED_HOLES
  const range = standardRange ?? smallestHoleRange(extended, EXTENDED_HOLES, required)
  if (!range) throw new Error('练习音域超出 C 调半音阶口琴的音域。')

  const notesFor = (spelling: AnswerAccidental) => {
    const answers = new Map(pitches[spelling].map(answer => [answer.midi, answer]))
    return range.actions.flatMap(action => {
      const answer = answers.get(action.midi)
      return answer ? [{ ...action, answer }] : []
    })
  }
  return {
    instrument,
    holes: Array.from({ length: range.length }, (_, index) => range.first + index),
    notes: { '': notesFor(''), '#': notesFor('#'), b: notesFor('b') },
  }
}
