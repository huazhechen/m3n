import { expect, it, vi } from 'vitest'
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { earCadence, earFeedback, earKeys, earQuestion, meters } from './ear-exercise'
import { createRhythmExercise, DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_RHYTHM_LEVELS, startTimedSightReading } from './sight-reading'
import { startPracticeClicks } from './sight-reading-count-in'

it('keeps the same major cadence and tonic across registers and questions', () => {
  const cadence = earCadence(60)
  expect(cadence.map(step => step.pitch)).toEqual([60, 64, 67, 64, 65, 69, 72, 69, 67, 71, 74, 77, 67, 64, 60])
  expect(cadence.filter(step => step.cue?.high).map(step => step.pitch)).toEqual([72, 74, 77])
  expect(cadence.map(step => step.cue?.pitchClass)).toEqual(cadence.map(step => step.pitch! % 12))
  expect(cadence.flatMap((step, i) => step.root ? [[i, step.root.pitch]] : [])).toEqual([[0, 48], [4, 53], [8, 55], [12, 48]])
  for (const i of [0, 4, 8, 12]) {
    const chord = cadence.slice(i, i + 4)
    expect(chord[0]!.root!.durationMs).toBe(chord.reduce((sum, step) => sum + step.spanMs!, 0))
    expect(chord[0]!.root!.velocity).toBeGreaterThan(chord[0]!.velocity!)
  }
  expect(cadence.reduce((sum, step) => sum + step.spanMs!, 0)).toBe(4480)
  expect(cadence.at(-1)).toMatchObject({ pitch: 60, spanMs: 560, cue: { role: 'tonic' } })
  expect(earCadence(55).map(step => step.pitch)).toEqual(cadence.map(step => step.pitch! - 5))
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

it('stays silent for correct answers and accents the relevant notes of one ascending scale', () => {
  const seventh = { midi: 71, pitchClass: 11 }
  expect(earFeedback([seventh], [11])).toEqual([])
  const scale = earFeedback([seventh], [9])
  expect(scale.map(step => step.pitch)).toEqual([60, 62, 64, 65, 67, 69, 71, 72])
  expect(scale.map(step => step.cue?.role)).toEqual(['tonic', 'scale', 'scale', 'scale', 'scale', 'wrong', 'correct', 'tonic'])
  expect(scale.map(step => step.velocity)).toEqual([108, 62, 62, 62, 62, 108, 108, 108])
  const chromatic = { midi: 54, pitchClass: 6 }
  expect(earFeedback([chromatic], [3]).map(step => step.pitch)).toEqual([48, 50, 51, 52, 53, 54, 55, 57, 59, 60])
  expect(earFeedback([chromatic], [0])[0]?.cue).toMatchObject({ tonic: true, role: 'wrong' })
  expect(earFeedback([{ midi: 60, pitchClass: 0 }], [1])[0]?.cue).toMatchObject({ tonic: true, role: 'correct' })
})

it('plays exactly two phrases on a mistake with a cue for each sounding note', () => {
  const notes = [{ midi: 71, pitchClass: 11 }, { midi: 72, pitchClass: 0 }]
  expect(earFeedback(notes, [11, 0])).toEqual([])
  const feedback = earFeedback(notes, [10, 0])
  expect(feedback.map(step => step.pitch)).toEqual([70, 72, undefined, 71, 72])
  expect(feedback.map(step => step.cue?.role)).toEqual(['wrong', 'correct', undefined, 'correct', 'correct'])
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
