import { analyzeM3N, m3nPitch, resolveScorePitches } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LEDGER_LINES,
  generateSightReadingRound, scoreSightReading, type SightReadingSettings,
} from './sight-reading'

function staffPosition(token: string, key: string) {
  const { pname, oct } = m3nPitch(token, key)
  return oct * 7 + 'cdefgab'.indexOf(pname)
}

function motif(positions: number[]) {
  const first = positions[1]! - positions[0]!
  const second = positions[2]! - positions[1]!
  if (Math.abs(first) === 1) return 'scale'
  if (Math.abs(first) === 4) return 'fifths'
  return first === second ? 'arpeggio' : 'thirds'
}

describe('sight-reading exercises', () => {
  it('engraves four complete measures with all four motifs, a tonic ending, and aligned answers', () => {
    let seed = 2048
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const bounds = new Map<number, { low: number; high: number }>()
    const take = (key: string, ledgerLines: SightReadingSettings['ledgerLines'], advanced: boolean) => {
      const round = generateSightReadingRound({
        ...DEFAULT_SIGHT_READING_SETTINGS, key, ledgerLines, complexRhythm: advanced, accidentals: advanced,
      }, random)
      const { score, diagnostics } = analyzeM3N(round.source)
      const measures = score.parts.get('score')!.melody.filter(measure => measure.events.length)
      expect(diagnostics).toEqual([])
      expect(measures.map(measure => measure.events.reduce((sum, event) => sum + event.beats, 0))).toEqual([4, 4, 4, 4])
      const tonicDegree = key.endsWith('m') ? '6' : '1'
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
      expect(positions.map(motif).sort()).toEqual(['arpeggio', 'fifths', 'scale', 'thirds'])
      expect(round.answers.at(-1)).toEqual({ degree: Number(tonicDegree), accidental: '' })
      const notes = notesByMeasure.flat()
      expect(notes.some(event => event.beats < 1)).toBe(advanced)
      expect(round.answers.filter(answer => answer.accidental)).toHaveLength(advanced ? 1 : 0)

      const resolved = resolveScorePitches(measures)
      expect(round.answers).toHaveLength(notes.length)
      for (const [index, event] of notes.entries()) {
        const answer = round.answers[index]!
        const token = event.pitches[0]!
        expect(answer.degree).toBe(Number(token[0]))
        const suffix = /[ed]+$/.exec(token)?.[0] ?? ''
        const { pname, oct, accidGes } = m3nPitch(`${answer.degree}${answer.accidental}${suffix}`, event.key)
        expect(resolved.get(event)?.[0]?.replace(/:n$/, ':')).toBe(`${pname}:${oct}:${accidGes === 'n' ? '' : accidGes}`)
      }
    }
    for (const key of [...SIGHT_READING_KEYS.major, ...SIGHT_READING_KEYS.minor]) {
      for (const ledgerLines of SIGHT_READING_LEDGER_LINES) {
        take(key, ledgerLines, false)
        take(key, ledgerLines, true)
      }
    }
    expect(bounds.get(0)).toEqual({ low: 30, high: 38 })
    expect(bounds.get(1)).toEqual({ low: 28, high: 40 })
    expect(bounds.get(2)).toEqual({ low: 26, high: 42 })
    expect(bounds.get(3)).toEqual({ low: 24, high: 44 })
  })

  it('prioritizes accuracy and caps the speed contribution', () => {
    expect(scoreSightReading(16, 0, 12_000)).toEqual({ score: 100, errorRate: 0, secondsPerNote: .75 })
    expect(scoreSightReading(16, 0, 64_000)).toEqual({ score: 90, errorRate: 0, secondsPerNote: 4 })
    expect(scoreSightReading(16, 4, 12_000)).toEqual({ score: 80, errorRate: .2, secondsPerNote: .75 })
  })
})
