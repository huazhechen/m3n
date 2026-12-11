import { analyzeM3N, compileScorePerformance, m3nPitch, resolveScorePitches } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica } from './harmonica-sight-reading'
import { harmonicaLayout, isScaleTone } from './harmonica-scales'
import { keyPitchClass } from './transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_FIRST_HOLES, SIGHT_READING_KEYS, SIGHT_READING_RHYTHMS,
  generateSightReadingRound, scoreSightReading, sightReadingPitches, type SightReadingSettings,
} from './sight-reading'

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
}

describe('sight-reading exercises', () => {
  it('adds one lower hole at a time and retains the same upper endpoint', () => {
    expect(DEFAULT_SIGHT_READING_SETTINGS.firstHole).toBe(4)
    const ranges = SIGHT_READING_FIRST_HOLES.map(firstHole => {
      const chart = sightReadingHarmonica({ ...DEFAULT_SIGHT_READING_SETTINGS, firstHole })
      expect(chart.holes).toEqual(Array.from({ length: 9 - firstHole }, (_, index) => firstHole + index))
      const diatonic = chart.notes.map(note => note.midi)
      const all = harmonicaLayout().filter(action => action.hole >= firstHole && action.hole <= 8).map(note => note.midi)
      return [Math.min(...diatonic), Math.max(...diatonic), Math.min(...all), Math.max(...all)]
    })
    expect(ranges).toEqual([[72, 84, 72, 85], [71, 84, 71, 85], [67, 84, 67, 85], [64, 84, 64, 85], [60, 84, 60, 85]])

    const narrow = sightReadingHarmonica({ ...DEFAULT_SIGHT_READING_SETTINGS, key: 'Db', firstHole: 5 })
    expect(narrow.notes.find(note => note.midi === 85)).toMatchObject({ hole: 8, breath: 'blow', pressed: true, answer: { name: 'D♭' } })
  })

  it('keeps fixed pitch names and octave marks consistent with the written key', () => {
    const range = (key: SightReadingSettings['key']) => [...sightReadingPitches({ ...DEFAULT_SIGHT_READING_SETTINGS, key }).values()].map(({ answer }) => answer)
    const c = range('C#').find(answer => answer.midi === 72)!
    expect(c).toMatchObject({ name: 'B♯', octave: 4, degree: 7, midi: 72 })
    expect(sightReadingAnswerOctave(c, 'fixed')).toBe(0)
    expect(range('F').some(note => note.name === 'B♭')).toBe(true)
    const seventh = range('G').find(answer => answer.degree === 7)!
    expect(sightReadingAnswerLabel(seventh, 'fixed')).toBe('F♯')
    expect(sightReadingAnswerLabel(seventh, 'movable')).toBe('7')
  })

  it('keeps eight complete measures, weighted motifs across bar lines, and aligned answers', () => {
    let seed = 2048
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const patterns = { scale: 0, thirds: 0, fifths: 0, arpeggio: 0 }
    let crossingBarlines = 0
    let variedRounds = 0
    const take = (key: SightReadingSettings['key'], firstHole: SightReadingSettings['firstHole'], advanced: boolean) => {
      const settings: SightReadingSettings = {
        ...DEFAULT_SIGHT_READING_SETTINGS, key, firstHole, rhythms: advanced ? ['eighth', 'sixteenth'] : [],
      }
      const round = generateSightReadingRound(settings, random)
      const chart = sightReadingHarmonica(settings)
      const actions = harmonicaLayout().filter(action => action.hole >= firstHole && action.hole <= 8)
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
      for (const firstHole of SIGHT_READING_FIRST_HOLES) {
        take(key, firstHole, false)
        take(key, firstHole, true)
      }
    }
    expect(Object.values(patterns).every(count => count > 0)).toBe(true)
    expect(patterns.scale).toBeGreaterThan(patterns.fifths)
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
        const found = new Set<SightReadingSettings['rhythms'][number]>()
        let continuations = 0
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
          for (const [index, event] of events.entries()) {
            if (!event.tie) continue
            expect(events[index + 1]?.pitches).toEqual(event.pitches)
            found.add('tie')
            continuations++
          }
        }
        const performance = compileScorePerformance(score)
        expect(found).toEqual(new Set(rhythms))
        expect(performance.elements).toHaveLength(round.answers.length + continuations)
        expect(performance.notes.map(note => note.pitch)).toEqual(round.answers.map(answer => answer.midi))
        if (!rhythms.length) expect(performance.notes.map(note => note.end - note.start)).toEqual(Array(32).fill(1))
      }
    }
  })

  it('prioritizes accuracy and caps the speed contribution', () => {
    expect(scoreSightReading(16, 0, 12_000)).toEqual({ score: 100, errorRate: 0, secondsPerNote: .75 })
    expect(scoreSightReading(16, 0, 64_000)).toEqual({ score: 90, errorRate: 0, secondsPerNote: 4 })
    expect(scoreSightReading(16, 4, 12_000)).toEqual({ score: 80, errorRate: .2, secondsPerNote: .75 })
  })
})
