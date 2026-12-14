export const earLevels = ['基础', '进阶', '困难'] as const
export const meters = ['2/4', '3/4', '4/4', '6/8'] as const
export type Meter = typeof meters[number]
export type EarSettings = { difficulty: typeof earLevels[number]; length: number }
export const defaultEar: EarSettings = { difficulty: '基础', length: 1 }
const intervals = [0, 2, 4, 5, 7, 9, 11]

export function earDifficulty(value: unknown): EarSettings['difficulty'] {
  return value === '高级' ? '困难' : earLevels.find(level => level === value) ?? defaultEar.difficulty
}

export function readPracticeOptions(): { ear: EarSettings; meter: Meter } {
  try {
    const { difficulty, length, meter } = JSON.parse(localStorage.getItem('m3n:practice-options') ?? '{}')
    return {
      ear: { difficulty: earDifficulty(difficulty),
        length: Number.isInteger(length) && length >= 1 && length <= 5 ? length : 1 },
      meter: meters.includes(meter) ? meter : '4/4',
    }
  } catch { return { ear: defaultEar, meter: '4/4' } }
}

export const earKeys = Array.from({ length: 12 }, (_, pitchClass) => {
  const degree = intervals.filter(n => n <= pitchClass).length
  const accidental = intervals[degree - 1] !== pitchClass
  return { pitchClass, position: pitchClass, degree, accidental,
    label: degree + (accidental ? '♯' : ''), alias: accidental ? (degree + 1) + '♭' : undefined }
})

export function earCadence(tonic: number) {
  // I–IV–V7–I with a moving bass and close upper voices.
  return [[-12, 0, 4, 7], [-7, 0, 5, 9], [-5, -1, 2, 5], [-12, 0, 4, 7]]
    .map(chord => chord.map(offset => tonic + offset))
}

type EarNote = { pitchClass: number; midi: number }
type EarQuestion = { tonic: number; notes: EarNote[] }

// Diatonic steps relative to the last note. Use the tail for shorter phrases.
const contours = [
  [4, 3, 2, 1, 0], [-4, -3, -2, -1, 0], [0, 1, 2, 1, 0], [0, -1, -2, -1, 0],
  [0, 2, 4, 2, 0], [2, 0, 2, 1, 0], [0, 0, -2, -1, 0], [2, 1, 0, 1, 0],
  [-2, -1, 0, 2, 0], [0, 2, 1, 1, 0], [3, 1, 2, 1, 0],
]

export function earQuestion(settings: EarSettings, previous?: EarQuestion, random = Math.random): EarQuestion {
  const pick = <T,>(values: T[]) => values[Math.floor(random() * values.length)]!
  const tonic = previous?.tonic ?? 55 + Math.floor(random() * 12)
  const wide = settings.difficulty !== '基础'
  const scale = wide ? [-12, 0, 12].flatMap(base => intervals.map(n => base + n)) : intervals
  const length = settings.length
  const altered = settings.difficulty === '困难' && random() < length * .09
  let offsets: number[]
  if (length === 1) {
    const options = altered ? [-12, 0, 12].flatMap(base => [1, 3, 6, 8, 10].map(n => base + n)) : scale
    offsets = [pick(options.filter(n => (n + 12) % 12 !== previous?.notes[0]?.pitchClass))]
  } else {
    const contour = pick(contours).slice(-length)
    const endings = scale.map((_, i) => i).filter(i => contour.every(step => scale[i + step] !== undefined))
    const stable = endings.filter(i => [0, 2, 4].includes(i % 7))
    const end = pick(stable.length && random() < .65 ? stable : endings)
    offsets = contour.map(step => scale[end + step]!)
    if (altered) {
      // Approach a natural note by semitone, preserving the direction where possible.
      const i = Math.floor(random() * (length - 1))
      const target = offsets[i + 1]!
      const direction = offsets[i]! > target ? 1 : -1
      offsets[i] = target + (intervals.includes((target + direction + 12) % 12) ? -direction : direction)
    }
  }
  return { tonic, notes: offsets.map(n => ({ pitchClass: (n + 24) % 12, midi: tonic + n })) }
}

export function earFeedback(notes: EarNote[], answers: number[]) {
  const correct = notes.map(note => note.midi)
  const chosen = notes.map((note, i) => note.midi - note.pitchClass + answers[i]!)
  const wrong = correct.some((pitch, i) => pitch !== chosen[i])
  if (notes.length === 1) {
    const resolve = (pitch: number, key: number): number[] => {
      const step = [0, 1, -2, 1, -2, -1, 1, 2, 1, 2, 1, 1][key]!
      if (!step) return [pitch]
      return [pitch, ...resolve(pitch + step, (key + step) % 12)]
    }
    const solution = resolve(correct[0]!, notes[0]!.pitchClass)
    return wrong ? [...resolve(chosen[0]!, answers[0]!), 0, ...solution] : solution
  }
  return wrong ? [...chosen, 0, ...correct] : correct
}
