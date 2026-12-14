import { compileScorePerformance, type ScoreDocument } from '@m3n/notation'
import { harmonicaLayout } from './harmonica-scales'
import { currentKeyIndex, isMinorKey } from './transpose-key'
import { SIGHT_READING_KEYS, type SightReadingAnswer, type SightReadingRound, type SightReadingSettings } from './sight-reading'

export type PracticeScore = { score: ScoreDocument; transpose: number }

export function practiceMeasures(score: ScoreDocument) {
  return [...score.parts.values()].flatMap(part => part.melody).filter(measure => !measure.interlude && (measure.events.length || measure.multiRest))
}

const scale = [0, 2, 4, 5, 7, 9, 11]
export function scoreAnswer(midi: number, key: string): SightReadingAnswer {
  const distance = midi - currentKeyIndex(key, 0) - 60
  const relative = (distance % 12 + 12) % 12
  const degree = scale.filter(value => value <= relative).length
  return { midi, degree, accidental: relative === scale[degree - 1] ? '' : '♯',
    name: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][midi % 12]!, octave: Math.floor(midi / 12) - 1, movableOctave: Math.floor(distance / 12) }
}

export function scoreHarmonica(answers: SightReadingAnswer[], key: string) {
  const actions = harmonicaLayout()
  const pitches = answers.map(answer => answer.midi)
  const low = Math.min(...pitches)
  const high = Math.max(...pitches)
  const outside = low < 60 || high > Math.max(...actions.map(action => action.midi))
  const first = outside ? 1 : actions.find(action => action.midi === low)?.hole ?? 1
  const last = outside ? 12 : Math.max(first, actions.find(action => action.midi === high)?.hole ?? 12)
  const holes = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const notes = actions.filter(action => holes.includes(action.hole)).map(action => ({ ...action, answer: scoreAnswer(action.midi, key) }))
  return { holes, notes }
}

// Practise the written melody once. Navigation outside the selection, accompaniment,
// lyrics and ornaments must not introduce additional attacks.
export function scoreExercise({ score, transpose }: PracticeScore, from: number, to: number): SightReadingRound {
  const selected = practiceMeasures(score).slice(from - 1, to)
  if (!selected.length) throw new Error('请选择有效的小节范围')
  const first = selected[0]!.events[0] ?? selected[0]!.multiRestState
  const key = first?.key ?? score.key
  const signature = currentKeyIndex(key, transpose + (isMinorKey(key) ? 3 : 0))
  const practiceKey = SIGHT_READING_KEYS.find(value => currentKeyIndex(value, 0) === signature)!
  const melody = selected.map((measure, index) => ({
    multiRest: measure.multiRest, multiRestState: measure.multiRestState,
    right: index === selected.length - 1 ? 'end' : 'single',
    events: measure.events.map((event, position) => ({
      ...event, playbackId: undefined, keyPasses: undefined, keyPassOctaves: undefined,
      tie: event.tie && (position < measure.events.length - 1 || index < selected.length - 1),
      postfixes: [], navigation: [], sectionLabel: undefined, chord: undefined, text: undefined,
      expression: undefined, dynamic: undefined,
    })),
  }))
  const document: ScoreDocument = { ...score, key, title: '', subtitle: '', composer: '', singer: '', lyricist: '', arranger: '', origin: '', copyright: '', note: '', transpose: '',
    order: undefined, orderKeys: undefined, orderKeyOctaves: undefined, sections: undefined, paragraphs: undefined,
    lyrics: [], intervals: [], hasExplicitTempo: false,
    meterCount: first?.meterCount ?? score.meterCount, meterUnit: first?.meterUnit ?? score.meterUnit,
    parts: new Map([['score', { melody, bass: [] }]]) }
  const performance = compileScorePerformance(document)
  const attacks = new Map<number, number>()
  for (const note of performance.notes) {
    const pitch = note.channel === 9 ? 60 : note.pitch + transpose
    attacks.set(note.start, Math.max(attacks.get(note.start) ?? 0, pitch))
  }
  if (!attacks.size) throw new Error('所选小节只有休止，请调整范围')
  const answers = [...attacks.values()].map(midi => scoreAnswer(midi, practiceKey))
  return { source: '', answers, selection: { document, transpose, key: practiceKey, from, to } }
}

export function rhythmTempo(tempo: SightReadingSettings['tempo']) {
  return tempo === 'free' ? 60 : tempo
}
