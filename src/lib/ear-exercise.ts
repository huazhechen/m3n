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

export type EarCue = {
  pitchClass: number
  role: 'tonic' | 'correct' | 'wrong' | 'scale'
  caption: string
  tonic?: boolean
  high?: boolean
}
export type EarStep = {
  pitch?: number
  velocity?: number
  spanMs?: number
  root?: { pitch: number; velocity: number; durationMs: number }
  durationMs?: number
  cue?: EarCue
}

export function earCadence(tonic: number): EarStep[] {
  const beat = 280
  const chords = [
    { name: 'I', bass: -12, melody: [0, 4, 7, 4] },
    { name: 'IV', bass: -7, melody: [5, 9, 12, 9] },
    { name: 'V7', bass: -5, melody: [7, 11, 14, 17] },
    { name: 'I', bass: -12, melody: [7, 4, 0] },
  ]
  return chords.flatMap(({ name, bass, melody }) => melody.map((offset, i): EarStep => {
    const pitchClass = offset % 12
    const spanMs = beat * (i === melody.length - 1 ? 5 - melody.length : 1)
    return {
      root: i === 0 ? { pitch: tonic + bass, velocity: 106, durationMs: beat * 4 } : undefined,
      pitch: tonic + offset, velocity: pitchClass === 0 ? 94 : 84, spanMs, durationMs: spanMs - 30,
      cue: { pitchClass, role: pitchClass === 0 ? 'tonic' : 'scale', high: offset >= 12, caption: '定调 · ' + name },
    }
  }))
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

export function earFeedback(notes: EarNote[], answers: number[]): EarStep[] {
  if (notes.every((note, i) => note.pitchClass === answers[i])) return []
  if (notes.length === 1) {
    const target = notes[0]!
    const base = target.midi - target.pitchClass
    const scale = [...new Set([...intervals, target.pitchClass, answers[0]!, 12])].sort((a, b) => a - b)
    return scale.map(offset => {
      const pitchClass = offset % 12
      const role = offset === target.pitchClass ? 'correct' : offset === answers[0] ? 'wrong'
        : pitchClass === 0 ? 'tonic' : 'scale'
      const caption = { correct: '正确答案', wrong: '你的回答', tonic: '主音', scale: '音阶' }[role]
      const accent = role !== 'scale'
      return { pitch: base + offset, velocity: accent ? 108 : 62, durationMs: accent ? 440 : 240,
        cue: { pitchClass, role, caption, tonic: pitchClass === 0 } }
    })
  }
  const phrase = (response: boolean): EarStep[] => notes.map((note, i) => {
    const pitchClass = response ? answers[i]! : note.pitchClass
    return { pitch: note.midi - note.pitchClass + pitchClass,
      cue: { pitchClass, role: pitchClass === note.pitchClass ? 'correct' : 'wrong',
        caption: (response ? '你的回答' : '正确答案') + ' · ' + (i + 1) + '/' + notes.length } }
  })
  return [...phrase(true), {}, ...phrase(false)]
}
