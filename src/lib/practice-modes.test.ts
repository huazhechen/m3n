import { expect, it, vi } from 'vitest'
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { earCadence, earFeedback, earKeys, earQuestion, meters } from './ear-exercise'
import { createRhythmExercise, DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_RHYTHM_LEVELS, startTimedSightReading } from './sight-reading'
import { startPracticeClicks } from './sight-reading-count-in'

it('keeps the same major cadence and tonic across registers and questions', () => {
  expect(earCadence(60)).toEqual([[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 65], [48, 60, 64, 67]])
  const first = earQuestion({ difficulty: '基础', length: 1 }, undefined, () => 0)
  for (const difficulty of ['基础', '进阶', '困难'] as const) {
    const next = earQuestion({ difficulty, length: 1 }, first, () => .99)
    expect(next.tonic).toBe(first.tonic)
    expect(next.notes[0]!.midi - first.tonic).toBe(difficulty === '基础' ? 11 : 23)
  }
})

it('generates short phrases with at most one chromatic approach and no octave jumps', () => {
  for (const difficulty of ['基础', '进阶', '困难'] as const) {
    let seed = 17
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    const heard = new Set<number>()
    for (let i = 0; i < 250; i++) {
      const { notes, tonic } = earQuestion({ difficulty, length: 1 + i % 5 }, undefined, random)
      expect(notes).toHaveLength(1 + i % 5)
      expect(notes.filter(note => earKeys[note.pitchClass]!.accidental).length).toBeLessThanOrEqual(difficulty === '困难' ? 1 : 0)
      notes.forEach(({ pitchClass, midi }, index) => {
        heard.add(pitchClass)
        expect((midi - tonic + 24) % 12).toBe(pitchClass)
        if (difficulty === '基础') expect(midi - tonic).toBe(pitchClass)
        if (index) expect(Math.abs(midi - notes[index - 1]!.midi)).toBeLessThan(12)
      })
    }
    expect(heard.size).toBe(difficulty === '困难' ? 12 : 7)
  }
})

it('resolves single answers in their register and compares whole phrases', () => {
  const seventh = { midi: 71, pitchClass: 11 }
  expect(earFeedback([seventh], [11])).toEqual([71, 72])
  expect(earFeedback([seventh], [9])).toEqual([69, 71, 72, 0, 71, 72])
  expect(earFeedback([seventh, { midi: 72, pitchClass: 0 }], [10, 0])).toEqual([70, 72, 0, 71, 72])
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
