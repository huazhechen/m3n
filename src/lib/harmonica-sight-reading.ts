import type { HarmonicaAction } from './harmonica-scales'
import { SIGHT_READING_LAST_HOLE, sightReadingActions, sightReadingPitches, type SightReadingAnswer, type SightReadingSettings } from './sight-reading'

export type SightReadingLabelMode = 'movable' | 'fixed'

export type SightReadingHoleNote = HarmonicaAction & { answer: SightReadingAnswer }
export type SightReadingHarmonica = {
  holes: number[]
  notes: SightReadingHoleNote[]
}

export function sightReadingAnswerLabel(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  return labelMode === 'fixed' ? answer.name : String(answer.degree)
}

export function sightReadingAnswerOctave(answer: SightReadingAnswer, labelMode: SightReadingLabelMode) {
  return labelMode === 'fixed' ? answer.octave - 4 : answer.movableOctave
}

export function sightReadingHarmonica(settings: SightReadingSettings): SightReadingHarmonica {
  const actions = sightReadingActions(settings.firstHole)
  const answers = new Map([...sightReadingPitches(settings, actions).values()].map(({ answer }) => [answer.midi, answer]))
  return {
    holes: Array.from({ length: SIGHT_READING_LAST_HOLE - settings.firstHole + 1 }, (_, index) => settings.firstHole + index),
    notes: actions.flatMap(action => {
      const answer = answers.get(action.midi)
      return answer ? [{ ...action, answer }] : []
    }),
  }
}
