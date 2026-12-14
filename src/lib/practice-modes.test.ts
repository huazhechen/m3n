import { expect, it, vi } from 'vitest'
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { earQuestion, meters } from './ear-exercise'
import { createRhythmExercise, DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_RHYTHM_LEVELS, startTimedSightReading } from './sight-reading'
import { startPracticeClicks } from './sight-reading-count-in'

it('keeps a tonic per session except at advanced level and only generates natural degrees', () => {
  const settings = { difficulty: '基础', length: 5 } as const
  const first = earQuestion(settings, undefined, () => 0)
  const second = earQuestion(settings, first, () => .99)
  expect(second.tonic).toBe(first.tonic)
  expect(second.notes.map(note => note.degree)).toEqual([6, 6, 6, 6, 6])
  const high = earQuestion({ ...settings, difficulty: '高级' }, first, () => .99)
  expect(high.tonic).not.toBe(first.tonic)
  expect(high.notes[0]!.midi - high.tonic).toBe(23)
  const normal = earQuestion({ difficulty: '进阶', length: 1 }, first, () => .99)
  expect(normal.notes[0]!.midi - first.tonic).toBe(11)
})

it('fills every bar and includes rests at every difficulty and meter', () => {
  for (const meter of meters) for (const level of SIGHT_READING_RHYTHM_LEVELS.slice(1)) {
    const [count, unit] = meter.split('/').map(Number)
    for (const continuous of [false, true]) {
      const round = createRhythmExercise({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: level.rhythms }, continuous, meter)()
      const score = parseM3NDocument(round.source)
      const bars = score.parts.get('score')!.melody.filter(bar => bar.events.length)
      expect(bars).toHaveLength(8)
      for (const bar of bars) expect(bar.events.reduce((sum, event) => sum + event.beats, 0)).toBeCloseTo(count! * 4 / unit!)
      const rests = bars.flatMap(bar => bar.events).filter(event => event.kind === 'rest')
      expect(rests.length).toBeGreaterThan(0)
      expect(round.answers.filter(note => note.midi === 0)).toHaveLength(rests.length)
      expect(round.answers.filter(note => note.midi !== 0)).toHaveLength(compileScorePerformance(score).notes.length)
    }
  }
})

it('accepts silence, rejects extra hits once and allows an early pickup from a rest', () => {
  const notes = [0, 0, 71].map((pitch, start) => ({ pitch, start, end: start + 1, channel: 0, velocity: 64 }))
  const clock = startTimedSightReading(notes, 60, 0, false, true, undefined, true)
  expect(clock.advance(1000).errors).toBe(0)
  expect(clock.tap(1300).timing).toBe('误拍')
  expect(clock.tap(1500).errors).toBe(1)
  expect(clock.tap(1940).timing).toBe('精准')
  expect(clock.advance(3000)).toMatchObject({ errors: 1, missed: [1] })
})

it('plays two bars and mutes two bars repeatedly', () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  try {
    const start = vi.fn()
    const context = { state: 'running', currentTime: 0,
      createOscillator: () => ({ frequency: {}, connect() {}, start, stop() {} }),
      createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }),
    }
    const stop = startPracticeClicks(context as unknown as AudioContext, 60, performance.now(), 3)
    vi.advanceTimersByTime(5800)
    expect(start).toHaveBeenCalledTimes(6)
    vi.advanceTimersByTime(6000)
    expect(start).toHaveBeenCalledTimes(6)
    vi.advanceTimersByTime(300)
    expect(start).toHaveBeenCalledTimes(7)
    stop?.()
  } finally { vi.unstubAllGlobals(); vi.useRealTimers() }
})
