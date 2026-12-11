import { analyzeM3N, compileScorePerformance, m3nPitch, resolveScorePitches } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica } from './harmonica-sight-reading'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LEDGER_LINES,
  generateSightReadingRound, scoreSightReading, sightReadingRangePitches, type SightReadingSettings,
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
  it('covers the selected register with standard holes or a 16-hole low extension', () => {
    const settings = DEFAULT_SIGHT_READING_SETTINGS
    const normal = sightReadingHarmonica(settings)
    expect(normal.instrument).toBe(12)
    expect(normal.holes).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(normal.notes[''].find(note => note.hole === 1 && note.breath === 'blow')).toMatchObject({ midi: 60, pressed: false })
    expect(normal.notes[''].some(note => note.midi === 73)).toBe(false)
    const wide = sightReadingHarmonica({ ...settings, ledgerLines: 3, accidentals: true })
    expect(wide.instrument).toBe(16)
    expect(wide.holes.length).toBeGreaterThan(normal.holes.length)
    expect(wide.notes.b.some(note => note.midi === 52 && note.answer.name === 'F♭')).toBe(true)
    expect(wide.notes['#'].find(note => note.hole === 5 && note.answer.name === 'C♯' && note.answer.octave === 4)).toMatchObject({ breath: 'blow', pressed: true, midi: 61 })
  })

  it('keeps fixed pitch names and octave marks consistent with the written key', () => {
    const range = (key: SightReadingSettings['key']) => sightReadingRangePitches({ ...DEFAULT_SIGHT_READING_SETTINGS, key }, '')
    const c = range('C#').find(answer => answer.midi === 72)!
    expect(c).toMatchObject({ name: 'B♯', octave: 4, degree: 7, midi: 72 })
    expect(sightReadingAnswerOctave(c, 'fixed')).toBe(0)
    expect(range('F').some(note => note.name === 'B♭')).toBe(true)
    const flatSeven = sightReadingRangePitches({ ...DEFAULT_SIGHT_READING_SETTINGS, key: 'G' }, 'b').find(answer => answer.degree === 7)!
    expect(sightReadingAnswerLabel(flatSeven, 'fixed')).toBe('F♮')
    expect(sightReadingAnswerLabel(flatSeven, 'movable')).toBe('♭7')
  })

  it('keeps eight complete measures, weighted motifs across bar lines, and aligned answers', () => {
    let seed = 2048
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const bounds = new Map<number, { low: number; high: number }>()
    const patterns = { scale: 0, thirds: 0, fifths: 0, arpeggio: 0 }
    let crossingBarlines = 0
    let variedRounds = 0
    const take = (key: SightReadingSettings['key'], ledgerLines: SightReadingSettings['ledgerLines'], advanced: boolean) => {
      const settings = {
        ...DEFAULT_SIGHT_READING_SETTINGS, key, ledgerLines, complexRhythm: advanced, accidentals: advanced,
      }
      const round = generateSightReadingRound(settings, random)
      const chart = sightReadingHarmonica(settings)
      const { score, diagnostics } = analyzeM3N(round.source)
      const measures = score.parts.get('score')!.melody.filter(measure => measure.events.length)
      expect(diagnostics).toEqual([])
      expect(measures.map(measure => measure.events.reduce((sum, event) => sum + event.beats, 0))).toEqual(Array(8).fill(4))
      // The treble staff runs from E4 (30) to F5 (38), with two diatonic steps per ledger line.
      const low = 30 - 2 * ledgerLines
      const high = 38 + 2 * ledgerLines
      const notesByMeasure = measures.map(measure => measure.events.filter(event => event.kind === 'note'))
      const positions = notesByMeasure.map(notes => notes.map(event => staffPosition(event.pitches[0]!, event.key)))
      const lowest = Math.min(...positions.flat())
      const highest = Math.max(...positions.flat())
      expect(lowest).toBeGreaterThanOrEqual(low)
      expect(highest).toBeLessThanOrEqual(high)
      const covered = bounds.get(ledgerLines) ?? { low: Infinity, high: -Infinity }
      bounds.set(ledgerLines, { low: Math.min(covered.low, lowest), high: Math.max(covered.high, highest) })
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
      expect(round.answers.at(-1)).toMatchObject({ degree: 1, accidental: '' })
      const notes = notesByMeasure.flat()
      expect(notes.some(event => event.beats < 1)).toBe(advanced)
      expect(round.answers.filter(answer => answer.accidental)).toHaveLength(advanced ? 1 : 0)

      const resolved = resolveScorePitches(measures)
      expect(round.answers).toHaveLength(notes.length)
      expect(round.answers.map(answer => answer.midi)).toEqual(compileScorePerformance(score).notes.map(note => note.pitch))
      for (const mode of ['', '#', 'b'] as const) {
        if (mode && !advanced) continue
        const keys = new Set(chart.notes[mode].map(note => note.midi))
        expect(keys).toEqual(new Set(sightReadingRangePitches(settings, mode).map(answer => answer.midi)))
      }
      for (const [index, event] of notes.entries()) {
        const answer = round.answers[index]!
        expect(chart.notes[answer.accidental].some(note => note.midi === answer.midi && note.answer.degree === answer.degree)).toBe(true)
        const token = event.pitches[0]!
        expect(answer.degree).toBe(Number(token[0]))
        const suffix = /[ed]+$/.exec(token)?.[0] ?? ''
        const { pname, oct, accidGes } = m3nPitch(`${answer.degree}${answer.accidental}${suffix}`, event.key)
        expect(resolved.get(event)?.[0]?.replace(/:n$/, ':')).toBe(`${pname}:${oct}:${accidGes === 'n' ? '' : accidGes}`)
      }
    }
    for (const key of SIGHT_READING_KEYS) {
      for (const ledgerLines of SIGHT_READING_LEDGER_LINES) {
        take(key, ledgerLines, false)
        take(key, ledgerLines, true)
      }
    }
    expect(bounds.get(0)).toEqual({ low: 30, high: 38 })
    expect(bounds.get(1)).toEqual({ low: 28, high: 40 })
    expect(bounds.get(2)).toEqual({ low: 26, high: 42 })
    expect(bounds.get(3)).toEqual({ low: 24, high: 44 })
    expect(Object.values(patterns).every(count => count > 0)).toBe(true)
    expect(patterns.scale).toBeGreaterThan(patterns.fifths)
    expect(crossingBarlines).toBeGreaterThan(0)
    expect(variedRounds).toBeGreaterThan(0)
  })

  it('prioritizes accuracy and caps the speed contribution', () => {
    expect(scoreSightReading(16, 0, 12_000)).toEqual({ score: 100, errorRate: 0, secondsPerNote: .75 })
    expect(scoreSightReading(16, 0, 64_000)).toEqual({ score: 90, errorRate: 0, secondsPerNote: 4 })
    expect(scoreSightReading(16, 4, 12_000)).toEqual({ score: 80, errorRate: .2, secondsPerNote: .75 })
  })
})
