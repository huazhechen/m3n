import { analyzeM3N, compileScorePerformance, m3nPitch, parseM3NDocument, resolveScorePitches } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica, sightReadingSequentialLabels } from './harmonica-sight-reading'
import { harmonicaLayout, isScaleTone } from './harmonica-scales'
import { keyPitchClass } from './transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_LAST_HOLES, SIGHT_READING_KEYS, SIGHT_READING_RHYTHMS,
  createSightReadingStream, generateSightReadingRound, scoreSightReading, sightReadingButtonPitches, sightReadingPitches, startTimedSightReading, type SightReadingSettings,
} from './sight-reading'
import { createSightReadingPitchDetector } from './sight-reading-pitch'

function staffPosition(token: string, key: string) {
  const { pname, oct } = m3nPitch(token, key)
  return oct * 7 + 'cdefgab'.indexOf(pname)
}

function motif(positions: number[]) {
  const first = positions[1]! - positions[0]!
  const second = positions[2]! - positions[1]!
  if (Math.abs(first) === 1 && first === second) return 'scale'
  if (Math.abs(first) === 4 && (second === -first || second === -Math.sign(first))) return 'fifths'
  if (Math.abs(first) === 2 && first === second) return 'arpeggio'
  if (Math.abs(first) === 2 && (second === -first || second === -Math.sign(first))) return 'thirds'
  if (Math.abs(first) >= 5 && second === -Math.sign(first)) return 'leaps'
}

describe('sight-reading exercises', () => {
  it('adds one higher hole at a time and retains the lowest hole', () => {
    expect(DEFAULT_SIGHT_READING_SETTINGS.lastHole).toBe(4)
    const ranges = SIGHT_READING_LAST_HOLES.map(lastHole => {
      const chart = sightReadingHarmonica({ ...DEFAULT_SIGHT_READING_SETTINGS, lastHole })
      expect(chart.holes).toEqual(Array.from({ length: lastHole }, (_, index) => index + 1))
      const diatonic = chart.notes.map(note => note.midi)
      const all = harmonicaLayout().filter(action => action.hole <= lastHole).map(note => note.midi)
      return [Math.min(...diatonic), Math.max(...diatonic), Math.min(...all), Math.max(...all)]
    })
    expect(ranges).toEqual([[60, 72, 60, 73], [60, 74, 60, 75], [60, 77, 60, 78], [60, 81, 60, 82], [60, 84, 60, 85]])

    const narrow = sightReadingHarmonica({ ...DEFAULT_SIGHT_READING_SETTINGS, key: 'Db' })
    expect(narrow.notes.find(note => note.midi === 73)).toMatchObject({ hole: 4, breath: 'blow', pressed: true, answer: { name: 'D♭' } })
  })

  it('keeps fixed pitch names and octave marks consistent with the written key', () => {
    const range = (key: SightReadingSettings['key']) => [...sightReadingPitches({ ...DEFAULT_SIGHT_READING_SETTINGS, key }).values()].map(({ answer }) => answer)
    const c = range('C#').find(answer => answer.midi === 72)!
    expect(c).toMatchObject({ name: 'B♯', octave: 4, degree: 7, midi: 72 })
    expect(sightReadingAnswerOctave(c, 'pitch')).toBe(0)
    expect(range('F').some(note => note.name === 'B♭')).toBe(true)
    const seventh = range('G').find(answer => answer.degree === 7)!
    expect(sightReadingAnswerLabel(seventh, 'pitch')).toBe('F♯')
    expect(sightReadingAnswerLabel(seventh, 'degree')).toBe('7')
    expect(sightReadingAnswerLabel(seventh, 'movable-solfege')).toBe('si')
    expect(sightReadingAnswerLabel(seventh, 'fixed-solfege')).toBe('fa♯')
    expect(sightReadingSequentialLabels('movable-solfege').join(' ')).toBe('do re mi fa sol la si')
    expect(sightReadingSequentialLabels('fixed-solfege')).toEqual(sightReadingSequentialLabels('movable-solfege'))
  })

  it('offers seven names in the target octave, including the written accidentals', () => {
    for (const key of SIGHT_READING_KEYS) {
      const settings = { ...DEFAULT_SIGHT_READING_SETTINGS, key, lastHole: 8 as const }
      const pitches = [...sightReadingPitches(settings).values()]
      for (const { answer } of pitches) {
        for (const fixed of [false, true]) {
          const buttons = sightReadingButtonPitches(settings, answer, fixed)
          const labels = sightReadingSequentialLabels(fixed ? 'pitch' : 'degree')
          expect(labels[buttons.indexOf(answer.midi)]).toBe(fixed ? answer.name[0] : String(answer.degree))
          expect(buttons).toHaveLength(7)
        }
      }
    }
  })

  it('keeps eight complete measures, weighted motifs across bar lines, and aligned answers', () => {
    let seed = 2048
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const patterns = { scale: 0, thirds: 0, fifths: 0, arpeggio: 0, leaps: 0 }
    let crossingBarlines = 0
    let variedRounds = 0
    const take = (key: SightReadingSettings['key'], lastHole: SightReadingSettings['lastHole'], advanced: boolean) => {
      const settings: SightReadingSettings = {
        ...DEFAULT_SIGHT_READING_SETTINGS, key, lastHole, rhythms: advanced ? ['eighth', 'sixteenth'] : [],
      }
      const round = generateSightReadingRound(settings, random)
      const chart = sightReadingHarmonica(settings)
      const actions = harmonicaLayout().filter(action => action.hole <= lastHole)
      const playable = new Set(actions.map(action => action.midi))
      const { score, diagnostics } = analyzeM3N(round.source)
      const measures = score.parts.get('score')!.melody.filter(measure => measure.events.length)
      expect(diagnostics).toEqual([])
      expect(measures.map(measure => measure.events.reduce((sum, event) => sum + event.beats, 0))).toEqual(Array(8).fill(4))
      const notesByMeasure = measures.map(measure => measure.events.filter(event => event.kind === 'note'))
      const positions = notesByMeasure.map(notes => notes.map(event => staffPosition(event.pitches[0]!, event.key)))
      const melody = positions.flat()
      const barlines = positions.slice(0, -1).map((_, index) => positions.slice(0, index + 1).flat().length)
      const roundPatterns = new Set<string>()
      for (let index = 0; index < melody.length - 2; index++) {
        const pattern = motif(melody.slice(index, index + 3))
        if (!pattern) continue
        patterns[pattern]++
        roundPatterns.add(pattern)
        if (barlines.some(barline => index < barline && barline <= index + 2)) crossingBarlines++
      }
      expect(roundPatterns.size).toBeGreaterThan(0)
      if (roundPatterns.size < 4) variedRounds++
      expect(round.answers.at(-1)).toMatchObject({ degree: 1 })
      const notes = notesByMeasure.flat()
      expect(notes.some(event => event.beats < 1)).toBe(advanced)

      const resolved = resolveScorePitches(measures)
      expect(round.answers).toHaveLength(notes.length)
      expect(round.answers.map(answer => answer.midi)).toEqual(compileScorePerformance(score).notes.map(note => note.pitch))
      const diatonic = new Set([...playable].filter(midi => isScaleTone(midi, keyPitchClass(key))))
      expect(new Set(chart.notes.map(note => note.midi))).toEqual(diatonic)
      expect(chart.notes.every(note => actions.some(action => action.hole === note.hole
        && action.midi === note.midi && action.breath === note.breath && action.pressed === note.pressed))).toBe(true)
      for (const [index, event] of notes.entries()) {
        const answer = round.answers[index]!
        expect(playable.has(answer.midi)).toBe(true)
        expect(chart.notes.some(note => note.midi === answer.midi && note.answer.degree === answer.degree)).toBe(true)
        const token = event.pitches[0]!
        expect(token).toMatch(/^[1-7][ed]*$/)
        expect(answer.degree).toBe(Number(token[0]))
        const { pname, oct, accidGes } = m3nPitch(token, event.key)
        expect(resolved.get(event)?.[0]?.replace(/:n$/, ':')).toBe(`${pname}:${oct}:${accidGes === 'n' ? '' : accidGes}`)
      }
    }
    for (const key of SIGHT_READING_KEYS) {
      for (const lastHole of SIGHT_READING_LAST_HOLES) {
        take(key, lastHole, false)
        take(key, lastHole, true)
      }
    }
    expect(Object.values(patterns).every(count => count > 0)).toBe(true)
    expect(patterns.scale).toBeGreaterThan(patterns.fifths)
    expect(patterns.leaps).toBeGreaterThan(patterns.scale / 3)
    expect(crossingBarlines).toBeGreaterThan(0)
    expect(variedRounds).toBeGreaterThan(0)
  })

  it('generates full measures with each selected rhythm and one answer per attack', () => {
    const options = SIGHT_READING_RHYTHMS.map(option => option.value)
    for (const rhythms of [[], ...options.map(option => [option]), options]) {
      for (const seed of [.05, .5, .8]) {
        const round = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms }, () => seed)
        const { score, diagnostics } = analyzeM3N(round.source)
        const measures = score.parts.get('score')!.melody.filter(measure => measure.events.length)
        expect(diagnostics).toEqual([])
        expect(measures).toHaveLength(8)
        if (rhythms.length === 1 && rhythms.includes('eighth')) {
          expect(measures.some(measure => measure.events.some(event => event.beats === 2))).toBe(true)
        }
        const found = new Set<SightReadingSettings['rhythms'][number]>()
        for (const { events } of measures) {
          expect(events.reduce((sum, event) => sum + event.beats, 0)).toBeCloseTo(4)
          let beat = 0
          const syncopated = events.some(event => {
            const offbeatQuarter = beat % 1 === .5 && event.beats === 1
            beat += event.beats
            return offbeatQuarter
          })
          if (events.some(event => event.kind === 'tuplet')) found.add('triplet')
          if (events.some(event => event.beats === .25)) found.add('sixteenth')
          if (events.some(event => event.beats === 1.5 || event.beats === 3)) found.add('dotted')
          if (syncopated) found.add('syncopation')
          else if (events.some(event => event.beats === .5)) found.add('eighth')

        }
        const performance = compileScorePerformance(score)
        if (round.source.includes('~')) found.add('tie')
        for (const rhythm of rhythms) expect(found.has(rhythm)).toBe(true)
        if (!rhythms.includes('tie')) expect(found).toEqual(new Set(rhythms))
        expect(performance.elements.length).toBeGreaterThanOrEqual(round.answers.length)
        expect(performance.notes.map(note => note.pitch)).toEqual(round.answers.map(answer => answer.midi))
        if (!rhythms.length) expect(performance.notes.map(note => note.end - note.start)).toEqual(Array(32).fill(1))
      }
    }
  })

  it('generates varied tied durations across beats, measures and rows in complete batches', () => {
    let seed = 19
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const settings = { ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value) }
    const next = createSightReadingStream(settings, random)
    const pairs = new Set<string>()
    let crossRow = 0
    let chains = 0
    let tuplets = 0
    for (let roundIndex = 0; roundIndex < 120; roundIndex++) {
      const round = roundIndex % 2 ? next() : generateSightReadingRound(settings, random)
      const { score, diagnostics } = analyzeM3N(round.source)
      expect(diagnostics).toEqual([])
      if (/\[[^\]]*~[^\]]*:2\]/.test(round.source)) tuplets++
      const measures = score.parts.get('score')!.melody.filter(measure => measure.events.length)
      expect(measures).toHaveLength(8)
      for (const [measureIndex, measure] of measures.entries()) {
        expect(measure.events.reduce((sum, event) => sum + event.beats, 0)).toBeCloseTo(4)
        for (const [index, event] of measure.events.entries()) {
          if (!event.tie) continue
          const target = measure.events[index + 1] ?? measures[measureIndex + 1]?.events[0]
          if (event.kind !== 'note' || target?.kind !== 'note') continue
          expect(target.pitches).toEqual(event.pitches)
          pairs.add(`${event.beats}-${target.beats}`)
          if (target!.tie) chains++
          if (index === measure.events.length - 1 && measureIndex % 2 === 1) crossRow++
        }
      }
      expect(compileScorePerformance(score).notes.map(note => note.pitch)).toEqual(round.answers.map(answer => answer.midi))
    }
    for (const pair of ['0.5-0.25', '0.25-0.5', '1-0.5', '0.5-1', '0.75-0.25', '0.25-0.75']) {
      expect(pairs.has(pair), pair).toBe(true)
    }
    expect(crossRow).toBeGreaterThan(0)
    expect(chains).toBeGreaterThan(0)
    expect(tuplets).toBeGreaterThan(0)
  })

  it('prioritizes accuracy and caps the speed contribution', () => {
    expect(scoreSightReading(16, 0, 12_000)).toEqual({ score: 100, errorRate: 0, secondsPerNote: .75 })
    expect(scoreSightReading(16, 0, 64_000)).toEqual({ score: 90, errorRate: 0, secondsPerNote: 4 })
    expect(scoreSightReading(16, 4, 12_000)).toEqual({ score: 75, errorRate: .25, secondsPerNote: .75 })
    expect(scoreSightReading(16, 16, 12_000)).toEqual({ score: 0, errorRate: 1, secondsPerNote: .75 })
    expect(scoreSightReading(16, 4, 64_000, 30)).toEqual({ score: 75, errorRate: .25, secondsPerNote: 4 })
    expect(scoreSightReading(16, 16, 64_000, 30)).toEqual({ score: 0, errorRate: 1, secondsPerNote: 4 })
  })

  it('keeps generating full, playable batches without forcing a cadence', () => {
    let seed = 2048
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const next = createSightReadingStream({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: SIGHT_READING_RHYTHMS.map(option => option.value) }, random)
    const endingDegrees = new Set(Array.from({ length: 12 }, () => {
      const round = next()
      const { score, diagnostics } = analyzeM3N(round.source)
      const { notes } = compileScorePerformance(score)
      expect(diagnostics).toEqual([])
      expect(notes.map(note => note.pitch)).toEqual(round.answers.map(note => note.midi))
      expect(notes.at(-1)?.end).toBeCloseTo(32)
      expect(round.source.endsWith(' |')).toBe(true)
      return round.answers.at(-1)!.degree
    }))
    expect(endingDegrees.size).toBeGreaterThan(1)
  })

  it('uses one timing grid across rows and discards old misses while retaining the total', () => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4}\nN: 1 2 3 4 |'))
    const clock = startTimedSightReading(notes, 60, 0, true)
    clock.append(notes, 100)
    clock.advance(3_000)
    clock.answer(notes[3]!.pitch, 3_000)
    expect(clock.answer(notes[0]!.pitch, 3_750)).toMatchObject({ acceptedNext: true })
    expect(clock.advance(4_000)).toMatchObject({ index: 4, errors: 3, accepted: true })
    expect(clock.discardBefore(4)).toMatchObject({ errors: 3, missed: [] })
    expect(clock.advance(8_000)).toMatchObject({ index: 8, errors: 6, missed: [5, 6, 7], finishedAt: undefined })
    clock.discardBefore(8)
    clock.append(notes, 10_000)
    expect(clock.advance(10_500)).toMatchObject({ index: 8, errors: 6, missed: [] })
    expect(clock.answer(notes[0]!.pitch, 10_500)).toMatchObject({ accepted: true })
  })

  it.each([30, 60, 90])('sets triplet, tied and dotted deadlines at %i BPM', bpm => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4}\nN: ([1 2 3:2]) 4~ 4 5 | 1^. 3 |||'))
    const startedAt = 500
    const clock = startTimedSightReading(notes, bpm, startedAt)
    const at = (beat: number) => startedAt + beat * (60_000 / bpm)
    expect(clock.fraction(at(1 / 6))).toBeCloseTo(.5)
    const accepted = clock.answer(notes[0]!.pitch, at(0))
    expect(clock.answer(notes[0]!.pitch, at(0))).toBe(accepted)
    expect(clock.advance(at(1 / 3) - 1)).toBe(accepted)
    expect(clock.advance(at(1 / 3))).toMatchObject({ index: 1, missed: [] })
    expect(clock.advance(at(2))).toMatchObject({ index: 3, missed: [1, 2] })
    expect(clock.fraction(at(2))).toBeCloseTo(.5)
    clock.answer(notes[3]!.pitch, at(2))
    expect(clock.advance(at(3))).toMatchObject({ index: 4, missed: [1, 2] })
    expect(clock.advance(at(6.5))).toMatchObject({ index: 5, missed: [1, 2, 4] })
    expect(clock.fraction(at(6.5))).toBeCloseTo(5 / 6)
    expect(clock.advance(at(10))).toMatchObject({ index: 7, missed: [1, 2, 4, 5, 6], errors: 5, finishedAt: at(8) })
  })

  it.each([30, 60, 90])('credits a different next pitch up to a sixteenth early at %i BPM', bpm => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4}\nN: 1 2 2 3 |||'))
    const [first, second, repeated, last] = notes.map(note => note.pitch)
    const startedAt = 500
    const clock = startTimedSightReading(notes, bpm, startedAt)
    const at = (beat: number) => startedAt + beat * (60_000 / bpm)
    expect(clock.earlyPitch(at(.75))).toBeUndefined()
    expect(clock.answer(second!, at(.75))).toMatchObject({ index: 0, rejected: second })
    const accepted = clock.answer(first!, at(.75))
    expect(accepted).toMatchObject({ index: 0, accepted: true })
    expect(clock.answer(second!, at(.75) - 1)).toBe(accepted)
    expect(clock.earlyPitch(at(.75))).toBe(second)
    expect(clock.answer(second!, at(.75))).toMatchObject({ index: 0, acceptedNext: true })
    expect(clock.fraction(at(.75))).toBeCloseTo(.75)
    expect(clock.advance(at(1))).toMatchObject({ index: 1, accepted: true, missed: [] })
    expect(clock.earlyPitch(at(1.9))).toBeUndefined()
    expect(clock.answer(repeated!, at(1.9)).acceptedNext).toBeUndefined()
    expect(clock.answer(repeated!, at(2))).toMatchObject({ index: 2, accepted: true })
    expect(clock.answer(last!, at(2.9))).toMatchObject({ index: 2, acceptedNext: true })
    expect(clock.advance(at(4))).toMatchObject({ index: 4, missed: [], errors: 0, finishedAt: at(4) })
  })

  it('accepts pitch classes across octaves and requires a new answer for octave repetitions', () => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4}\nN: 1 1e 2 3 |||'))
    const clock = startTimedSightReading(notes, 60, 0, false, false)
    expect(clock.answer(72, 0)).toMatchObject({ accepted: true })
    expect(clock.earlyPitch(900)).toBeUndefined()
    expect(clock.answer(60, 900).acceptedNext).toBeUndefined()
    expect(clock.advance(1_000).accepted).toBeUndefined()
    expect(clock.answer(48, 1_000)).toMatchObject({ accepted: true })
    expect(clock.answer(50, 1_800)).toMatchObject({ acceptedNext: true })
    expect(clock.advance(2_000)).toMatchObject({ index: 2, accepted: true, errors: 0 })
    const exact = startTimedSightReading(notes, 60, 0)
    expect(exact.answer(72, 0)).toMatchObject({ rejected: 72 })
  })

  it('accepts a correction within the timed note and advances at the deadline', () => {
    const { notes } = compileScorePerformance(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||'))
    const clock = startTimedSightReading(notes, 60, 0)
    expect(clock.answer(65, 100)).toMatchObject({ index: 0, errors: 0, rejected: 65 })
    expect(clock.answer(notes[0]!.pitch, 500)).toMatchObject({ index: 0, accepted: true, errors: 0 })
    expect(clock.advance(1_000)).toMatchObject({ index: 1, errors: 0, missed: [] })
    expect(clock.answer(65, 1_200)).toMatchObject({ index: 1, rejected: 65 })
    expect(clock.advance(2_000)).toMatchObject({ index: 2, errors: 1, missed: [1] })
  })
})

it.each([44_100, 48_000, 96_000])('detects exact octaves and limits repeated reports at %i Hz', sampleRate => {
  const size = sampleRate > 48_000 ? 4096 : 2048
  const pitchFrame = (midi: number, phase: number) => {
    const radians = 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / sampleRate
    return Float32Array.from({ length: size }, (_, index) => {
      const x = radians * (index + phase)
      return .05 * Math.sin(x) + .09 * Math.sin(2 * x) + .04 * Math.sin(3 * x)
    })
  }
  for (const midi of [48, 60, 72, 85]) {
    const detector = createSightReadingPitchDetector(sampleRate, size)
    let now = 0
    const read = (frame: Float32Array) => detector.read(frame, now += 20)
    const reports: number[] = []
    for (let index = 0; index < 8; index++) {
      const pitch = read(pitchFrame(midi, index * 800))
      if (pitch !== undefined) reports.push(pitch)
    }
    expect(reports).toEqual([midi])
    for (let index = 0; index < 4; index++) expect(read(new Float32Array(size))).toBeUndefined()
    const repeated: number[] = []
    for (let index = 0; index < 4; index++) {
      const pitch = read(pitchFrame(midi, index * 800))
      if (pitch !== undefined) repeated.push(pitch)
    }
    expect(repeated).toEqual([midi])
  }
})

it.each([44_100, 48_000, 96_000])('filters unstable attacks, brief silence and harmonic jumps at %i Hz', sampleRate => {
  const size = sampleRate > 48_000 ? 4096 : 2048
  const detector = createSightReadingPitchDetector(sampleRate, size)
  const reports: number[] = []
  let now = 0
  function play(midi: number | null, frames: number, volume = .1) {
    for (let index = 0; index < frames; index++) {
      const frequency = midi === null ? 0 : 440 * 2 ** ((midi - 69) / 12)
      const signal = Float32Array.from({ length: size }, (_, sample) =>
        midi === null ? 0 : volume * Math.sin(2 * Math.PI * frequency * (sample / sampleRate + now / 1000)))
      const pitch = detector.read(signal, now)
      if (pitch !== undefined) reports.push(pitch)
      now += 10
    }
  }
  play(72, 3)
  play(67, 2)
  play(60, 8)
  expect(reports).toEqual([60])
  play(72, 5)
  play(60, 2)
  expect(reports).toEqual([60])
  play(62, 15)
  expect(reports).toEqual([60])
  play(62, 4, .015)
  play(62, 8)
  expect(reports).toEqual([60, 62])
  play(62, 20)
  expect(reports).toEqual([60, 62])
  play(62, 4, .015)
  play(62, 8)
  expect(reports).toEqual([60, 62, 62])
})

it.each([44_100, 48_000, 96_000])('detects quiet attacks after a louder note at %i Hz', sampleRate => {
  const size = sampleRate > 48_000 ? 4096 : 2048
  const detector = createSightReadingPitchDetector(sampleRate, size)
  const reports: number[] = []
  let now = 0
  function play(midi: number, volume: number, frames: number) {
    const frequency = 440 * 2 ** ((midi - 69) / 12)
    for (let index = 0; index < frames; index++) {
      const signal = Float32Array.from({ length: size }, (_, sample) =>
        volume * Math.sin(2 * Math.PI * frequency * (sample / sampleRate + now / 1000)))
      const pitch = detector.read(signal, now)
      if (pitch !== undefined) reports.push(pitch)
      now += 10
    }
  }
  play(60, .01, 20)
  expect(reports).toEqual([])
  play(60, .02, 12)
  expect(reports).toEqual([60])
  play(60, .02, 30)
  expect(reports).toEqual([60])
  play(60, 0, 4)
  play(62, .1, 15)
  expect(reports).toEqual([60, 62])
  play(62, .01, 30)
  expect(reports).toEqual([60, 62])
  play(62, 0, 4)
  play(64, .02, 15)
  expect(reports).toEqual([60, 62, 64])
})

it('ignores low-level broadband noise while detecting a quiet tone', () => {
  const sampleRate = 48_000, size = 2048
  const detector = createSightReadingPitchDetector(sampleRate, size)
  let seed = 17
  let now = 0
  const reports: number[] = []
  for (let frame = 0; frame < 80; frame++) {
    const signal = Float32Array.from({ length: size }, (_, index) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const noise = (seed / 2 ** 32 * 2 - 1) * .0003
      return noise + (frame >= 40 ? .02 * Math.sin(2 * Math.PI * 440 * (index / sampleRate + now / 1000)) : 0)
    })
    const pitch = detector.read(signal, now)
    if (pitch !== undefined) reports.push(pitch)
    now += 10
  }
  expect(reports).toEqual([69])
})

it('does not confirm an attack when animation frames reuse the same audio time', () => {
  const sampleRate = 48_000, size = 2048
  const detector = createSightReadingPitchDetector(sampleRate, size)
  const signal = Float32Array.from({ length: size }, (_, sample) => .1 * Math.sin(2 * Math.PI * 440 * sample / sampleRate))
  for (let index = 0; index < 20; index++) expect(detector.read(signal, 0)).toBeUndefined()
  expect(detector.read(signal, 60)).toBe(69)
  for (let index = 0; index < 20; index++) expect(detector.read(signal, 60)).toBeUndefined()
  expect(detector.read(signal, 180)).toBeUndefined()
  const quiet = Float32Array.from(signal, value => value * .1)
  expect(detector.read(quiet, 190)).toBeUndefined()
  expect(detector.read(quiet, 220)).toBeUndefined()
  expect(detector.read(signal, 230)).toBeUndefined()
  expect(detector.read(signal, 290)).toBe(69)
})
