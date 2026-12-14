import { compileScorePerformance, resolveScorePitches, scoreEventIds, m3nPitch, type PerformanceNote, type ScoreDocument } from '@m3n/notation'
import { harmonicaLayout } from './harmonica-scales'
import { TRANSPOSE_KEYS, currentKeyIndex, isMinorKey } from './transpose-key'
import { SIGHT_READING_KEYS, type SightReadingAnswer, type SightReadingRound, type SightReadingSettings } from './sight-reading'

export type PracticeScore = { score: ScoreDocument; transpose: number }

export function practiceMeasures(score: ScoreDocument) {
  return [...score.parts.values()].flatMap(part => part.melody).filter(measure => !measure.interlude && (measure.events.length || measure.multiRest))
}

export const scoreScale = [0, 2, 4, 5, 7, 9, 11]
export function scoreAnswer(midi: number, key: string): SightReadingAnswer {
  const distance = midi - currentKeyIndex(key, 0) - 60
  const relative = (distance % 12 + 12) % 12
  const degree = scoreScale.filter(value => value <= relative).length
  return { midi, degree, accidental: relative === scoreScale[degree - 1] ? '' : '♯',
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
export function scoreExercise({ score, transpose }: PracticeScore, from: number, to: number, rhythm = false): SightReadingRound {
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
  const attacks = new Map<number, PerformanceNote>()
  for (const note of performance.notes) {
    const pitch = note.channel === 9 ? 60 : note.pitch + transpose
    if ((attacks.get(note.start)?.pitch ?? -1) < pitch) attacks.set(note.start, { ...note, pitch })
  }
  if (rhythm) {
    // The selection has a single voice. Walk its written slots in performance order
    // so that a tied continuation never gets mistaken for a rest.
    const elements = performance.elements
    performance.elements = []
    let slot = 0
    let cursor = 0
    let multi = 0
    for (const measure of melody) {
      if (measure.multiRest) {
        // A compressed rest has no playback element. Keep its single printed symbol.
        const state = measure.multiRestState ?? document
        const end = cursor + measure.multiRest * state.meterCount * 4 / state.meterUnit
        performance.elements.push({ start: cursor, end, xmlId: 'multi-' + multi++, rendition: 1, voice: 'score:melody' })
        attacks.set(cursor, { start: cursor, end, pitch: 0, velocity: 0, channel: 0 })
        cursor = end
      }
      for (const event of measure.events) {
        const count = event.kind === 'tuplet' ? event.pitches.length : 1
        for (let i = 0; i < count; i++) {
          const element = elements[slot++]!
          performance.elements.push(element)
          const { start, end } = element
          cursor = end
          if (event.kind === 'rest' || (event.kind === 'tuplet' && event.pitches[i] === '0')) {
            attacks.set(start, { start, end, pitch: 0, velocity: 0, channel: 0 })
          }
        }
      }
    }
  }
  if (!attacks.size) throw new Error('所选小节只有休止，请调整范围')
  performance.notes = [...attacks.values()].sort((a, b) => a.start - b.start)
  // Retain the written letter even when two spellings share one MIDI pitch.
  const ids = scoreEventIds(document)
  const pitches = resolveScorePitches(melody)
  const written = new Map(melody.flatMap(measure => measure.events.map(event => [ids.get(event), pitches.get(event)!] as const)))
  const slots = new Map(performance.elements.map(element => [element.start, element]))
  const letters = 'CDEFGAB'
  const tonic = letters.indexOf(m3nPitch('1', key).pname.toUpperCase())
  const fixedRoot = transpose ? letters.indexOf(TRANSPOSE_KEYS[signature]![0]!) : tonic
  const alteration: Record<string, number> = { s: 1, ss: 2, x: 2, f: -1, ff: -2 }
  const sign = (pitch: number, base: number) => ['', '♯', '♭'][[0, 1, 11].indexOf((pitch - base + 12) % 12)]
  const answers = performance.notes.map((note, i) => {
    note.end = performance.notes[i + 1]?.start ?? performance.beats
    const answer = scoreAnswer(note.pitch, practiceKey)
    const slot = slots.get(note.start)
    if (!slot || rhythm) return answer
    const tokens = written.get(slot.xmlId) ?? []
    const token = slot.tupletSlot === undefined ? tokens.find(value => {
      const [letter, octave, accidental] = value.split(':')
      const base = scoreScale[letters.indexOf(letter!.toUpperCase())]!
      return (Number(octave) + 1) * 12 + base + (alteration[accidental!] ?? 0) + transpose === note.pitch
    }) : tokens[slot.tupletSlot]
    if (!token) return answer
    const degree = (letters.indexOf(token[0]!.toUpperCase()) - tonic + 7) % 7
    const fixed = (fixedRoot + degree) % 7
    const movableSign = sign(note.pitch - signature, scoreScale[degree]!)
    const fixedSign = sign(note.pitch, scoreScale[fixed]!)
    if (movableSign !== undefined) Object.assign(answer, { degree: degree + 1, accidental: movableSign })
    if (fixedSign !== undefined) answer.name = letters[fixed]! + fixedSign
    return answer
  })
  return { source: '', answers, selection: { document, performance, transpose, key: practiceKey, from, to } }
}

export function rhythmTempo(tempo: SightReadingSettings['tempo']) {
  return tempo === 'free' ? 60 : tempo
}
