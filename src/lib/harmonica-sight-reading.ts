import type { HarmonicaAction } from './harmonica-scales'
import { sightReadingActions, sightReadingPitches, type SightReadingAnswer, type SightReadingSettings } from './sight-reading'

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
