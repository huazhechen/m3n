export const earLevels = ['基础', '进阶', '高级'] as const
export const meters = ['2/4', '3/4', '4/4', '6/8'] as const
export type Meter = typeof meters[number]
export type EarSettings = { difficulty: typeof earLevels[number]; length: number }
export const defaultEar: EarSettings = { difficulty: '基础', length: 1 }
const intervals = [0, 2, 4, 5, 7, 9, 11]

export function readPracticeOptions(): { ear: EarSettings; meter: Meter } {
  try {
    const { difficulty, length, meter } = JSON.parse(localStorage.getItem('m3n:practice-options') ?? '{}')
    return {
      ear: { difficulty: earLevels.includes(difficulty) ? difficulty : defaultEar.difficulty,
        length: Number.isInteger(length) && length >= 1 && length <= 5 ? length : 1 },
      meter: meters.includes(meter) ? meter : '4/4',
    }
  } catch { return { ear: defaultEar, meter: '4/4' } }
}

export function earQuestion(settings: EarSettings, previous?: EarQuestion, random = Math.random) {
  const advanced = settings.difficulty === '高级'
  const tonic = previous && !advanced ? previous.tonic : 55 + Math.floor(random() * 12)
  const degrees = settings.difficulty === '基础' ? [1, 2, 3, 5, 6] : [1, 2, 3, 4, 5, 6, 7]
  const notes = Array.from({ length: settings.length }, (_, i) => {
    const choices = previous && settings.length === 1 ? degrees.filter(n => n !== previous.notes[i]?.degree) : degrees
    const degree = choices[Math.floor(random() * choices.length)]!
    const base = tonic + (advanced ? (Math.floor(random() * 3) - 1) * 12 : 0)
    return { degree, base, midi: earPitch(base, degree) }
  })
  return { tonic, notes }
}
type EarQuestion = { tonic: number; notes: { degree: number; base: number; midi: number }[] }

export function earPitch(base: number, degree: number) {
  return base + intervals[degree - 1]!
}
