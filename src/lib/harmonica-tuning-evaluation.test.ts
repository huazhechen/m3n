import { describe, expect, it } from 'vitest'
import { harmonicaLayout, pitchLabel, type HarmonicaAction } from './harmonica-scales'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, harmonicaBenchmarkPhrases, harmonicaPositionContinuity, HARMONICA_BENCHMARK_RANGE, HARMONICA_PATTERN_FAMILIES, measureHarmonicaPhrase } from './harmonica-tuning-evaluation'

const start: HarmonicaAction = { hole: 2, breath: 'blow', pressed: false, midi: 64 }
const end: HarmonicaAction = { ...start, midi: 67 }
const middle: HarmonicaAction = { ...start, hole: 1, midi: 65 }

describe('harmonica tuning benchmark', () => {
  it('credits distinct playable near-optimal backups with diminishing returns', () => {
    const alternatives = [middle, { ...middle, hole: 3 }, { ...middle, hole: 2, breath: 'draw' } as const]
    const measure = (count: number) => measureHarmonicaPhrase([[start], alternatives.slice(0, count), [end]])
    expect(measure(1)).toMatchObject({ cost: 2, flexibility: 0, adjustedCost: 2 })
    expect(measure(2)).toMatchObject({ cost: 2, flexibility: .5, adjustedCost: 1.5 })
    // Two extra breath changes put the draw option outside the backup tolerance.
    expect(measure(3)).toMatchObject({ cost: 2, flexibility: .5, adjustedCost: 1.5 })
    const tied = measureHarmonicaPhrase([[start], [middle, { ...middle, hole: 3 }, { ...middle, breath: 'draw' }], [{ ...end, breath: 'draw' }]])
    expect(tied.flexibility).toBe(.75)
    const unusable = measureHarmonicaPhrase([[start], [middle, { ...middle, hole: 8 }, { ...middle, pressed: true }], [end]])
    expect(unusable).toMatchObject({ cost: 2, flexibility: 0, adjustedCost: 2 })
  })

  it('uses both neighbors to measure the value of a backup', () => {
    const target = { ...end, hole: 4 }
    const choices = [[start], [{ ...middle, hole: 1 }, { ...middle, hole: 3 }], [target]]
    const forward = measureHarmonicaPhrase(choices)
    const backward = measureHarmonicaPhrase([...choices].reverse())
    expect(forward.actions[1]!.hole).toBe(3)
    expect(forward.flexibility).toBe(0)
    expect(backward).toMatchObject({ total: forward.total, flexibility: forward.flexibility, adjustedCost: forward.adjustedCost })
  })

  it('gives each tuning the same playable phrases in all three families and twelve keys', () => {
    const [low, high] = HARMONICA_BENCHMARK_RANGE
    const tunings = ['standard', 'c6', 'diminished', 'full-blow-draw', 'max', 'folded'] as const
    const playable = tunings.map(tuning => new Set(harmonicaLayout(tuning).map(action => action.midi)))
    for (let key = 0; key < 12; key++) for (const family of HARMONICA_PATTERN_FAMILIES) {
      const phrases = harmonicaBenchmarkPhrases(key)[family]
      expect(phrases.length).toBeGreaterThan(0)
      const unique = new Set<string>()
      for (const phrase of phrases) {
        expect(unique.has(phrase.join(','))).toBe(false)
        expect(unique.has([...phrase].reverse().join(','))).toBe(false)
        unique.add(phrase.join(','))
        expect(phrase.every(pitch => pitch >= low && pitch <= high && playable.every(layout => layout.has(pitch)))).toBe(true)
      }
    }
    const sample = harmonicaBenchmarkPhrases(0)
    expect(sample.steps).toContainEqual([64, 65, 67, 69, 71])
    expect(sample.thirds).toContainEqual([64, 67, 71, 74, 77])
    expect(sample.chromatic).toContainEqual([65, 66, 67, 68, 69])
  })

  it('shares the extended final hole across all solo variants', () => {
    for (const tuning of ['standard', 'c6', 'max'] as const) {
      const layout = harmonicaLayout(tuning)
      expect(layout.filter(action => action.hole === 12).map(action => action.midi)).toEqual([96, 97, 95, 98])
      expect(new Set(layout.map(action => action.midi))).toEqual(new Set(Array.from({ length: 39 }, (_, i) => 60 + i)))
    }
  })

  it('uses consistent absolute names and matches both ranges for the recommended layout', () => {
    expect([73, 85, 97].map(pitchLabel)).toEqual(['D♭5', 'D♭6', 'D♭7'])
    for (const full of [false, true]) {
      const max = evaluateHarmonicaLayout(harmonicaLayout('max'), full)
      expect(evaluateC6Swaps([2, 6, 10], full).keys).toEqual(max.keys)
      expect(max.keys.flatMap(key => key.families).reduce((n, f) => n + f.phrases, 0)).toBe(full ? 647 : 479)
    }
  })

  it('covers the same 39 consecutive pitches with opposing rows on the folded layout', () => {
    const layout = harmonicaLayout('folded')
    expect(new Set(layout.map(action => action.midi))).toEqual(new Set(Array.from({ length: 39 }, (_, i) => 60 + i)))
    expect(layout.filter(a => a.breath === 'draw').map(a => a.midi)).toEqual(Array.from({ length: 24 }, (_, i) => 98 - i))
    expect(layout.filter(a => a.breath === 'blow').map(a => a.midi)).toEqual([...Array.from({ length: 22 }, (_, i) => 60 + i), 85, 83])
  })

  it('exchanges only the second hole in each C6 octave for MAX', () => {
    const source = harmonicaLayout('c6')
    for (const action of harmonicaLayout('max')) {
      const swapped = [2, 6, 10].includes(action.hole)
      const previous = source.find(candidate => candidate.hole === action.hole && candidate.pressed === action.pressed
        && (candidate.breath !== action.breath) === swapped)
      expect(action.midi).toBe(previous?.midi)
    }
    const c6 = evaluateHarmonicaTuning('c6'), max = evaluateHarmonicaTuning('max')
    expect(max.range).toEqual(c6.range)
    expect(c6.referenceChords.map(chord => chord.windows.length)).toEqual([3, 3, 2])
    expect(max.referenceChords.map(chord => chord.windows.length)).toEqual([0, 0, 0])
    for (const assessment of [c6, max]) {
      expect(assessment.keys).toHaveLength(12)
      expect(assessment.score).toBeCloseTo(assessment.keys.reduce((sum, key) => sum + key.score, 0) / assessment.keys.length)
      for (const key of assessment.keys) {
        expect(key.families.map(item => item.family)).toEqual(['chromatic', 'steps', 'thirds'])
        const [half, second, third] = key.families
        for (const metric of ['score', 'flexibility'] as const) {
          expect(key[metric]).toBeCloseTo((half[metric] + 8 * second[metric] + third[metric]) / 10)
        }
        expect(key.families.every(family => family.tailCost >= family.averageCost && family.score <= 10 * family.burden)).toBe(true)
      }
    }
  })

  it('scores each physical fingering independently and uses the same edge contexts in the common range', () => {
    for (const tuning of ['standard', 'c6', 'diminished', 'full-blow-draw', 'max', 'folded'] as const) {
      const colors = harmonicaPositionContinuity(harmonicaLayout(tuning))
      expect(colors).toHaveLength(48)
      expect(colors.every(value => Number.isFinite(value.cost) && value.contexts > 0)).toBe(true)
      expect(colors.find(value => value.action.midi === 64)?.contexts).toBe(3)
      expect(colors.find(value => value.action.midi === 94)?.contexts).toBe(3)
    }
    const c5 = harmonicaPositionContinuity(harmonicaLayout('standard')).filter(value => value.action.midi === 72)
    expect(c5).toHaveLength(3)
    expect(new Set(c5.map(value => value.cost)).size).toBeGreaterThan(1)
  })
})
