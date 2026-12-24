import { describe, expect, it } from 'vitest'
import { harmonicaLayout, pitchLabel, type HarmonicaAction } from './harmonica-scales'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, harmonicaBenchmarkPhrases, harmonicaPositionContinuity, HARMONICA_BENCHMARK_RANGE, HARMONICA_PATTERN_FAMILIES, measureHarmonicaPhrase, phraseImportance } from './harmonica-tuning-evaluation'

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

  it('gives each tuning the same playable phrases in all four families and twelve keys', () => {
    const [low, high] = HARMONICA_BENCHMARK_RANGE
    const tunings = ['standard', 'c6', 'diminished', 'full-blow-draw', 'max', 'periodic'] as const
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
    expect(sample.thirds).toContainEqual([64, 67, 71])
    expect(sample.chromatic).toContainEqual([65, 66, 67, 68, 69])
  })

  it('scores every chromatic window equally regardless of tonic or degree bonuses', () => {
    const layout = harmonicaLayout()
    for (const full of [false, true]) {
      const range = full ? [60, 97] as const : HARMONICA_BENCHMARK_RANGE
      const windows = harmonicaBenchmarkPhrases(0, range).chromatic
      expect(windows).toHaveLength(full ? 34 : 27)
      const costs = windows.map((pitches, i) => {
        expect(pitches).toEqual([0, 1, 2, 3, 4].map(d => range[0] + i + d))
        return measureHarmonicaPhrase(pitches.map(p => layout.filter(a => a.midi === p))).cost
      })
      const baseline = evaluateHarmonicaLayout(layout, full).keys[0]!.families[0]!
      expect(baseline.averageCost).toBeCloseTo(costs.reduce((sum, c) => sum + c, 0) / costs.length)
      for (const strength of [0, 1, 2]) {
        for (const key of evaluateHarmonicaLayout(layout, full, strength).keys) {
          expect(key.families[0]).toEqual(baseline)
        }
      }
      expect(evaluateHarmonicaLayout(harmonicaLayout('c6'), full).keys[0]!.families[0]!.score).not.toBe(baseline.score)
    }
  })

  it('includes every step contour up to reversal and only three-note diatonic thirds', () => {
    const { steps, turns, thirds } = harmonicaBenchmarkPhrases(0, [60, 72])
    expect(turns).toContainEqual([60, 62, 64, 62, 60])
    expect(turns).toContainEqual([60, 62, 60, 62, 60])
    const contours = new Set<string>()
    for (const phrase of [...steps, ...turns]) {
      expect(phrase).toHaveLength(5)
      const directions = phrase.slice(1).map((pitch, i) => Math.sign(pitch - phrase[i]!))
      contours.add(directions.join())
      contours.add(directions.reverse().map(d => -d).join())
    }
    expect(contours.size).toBe(16)
    expect(thirds).toEqual([[60, 64, 67], [62, 65, 69], [64, 67, 71], [65, 69, 72]])
  })

  it('weights degrees relative to the tonic, preserving reversal and transposition', () => {
    const phrase = [60, 67, 69]
    expect(phraseImportance(phrase, 0)).toBeCloseTo(1.2)
    expect(phraseImportance([62, 64, 65, 71], 0)).toBe(1)
    expect(phraseImportance([61, 63, 66, 68, 70], 0)).toBe(.5)
    expect(phraseImportance([60, 62, 63], 0)).toBeCloseTo(.9)
    expect(phraseImportance(phrase, 0, 0)).toBe(1)
    expect(phraseImportance([79, 77, 70], 10)).toBeCloseTo(1.2)
  })

  it('integrates the weighted upper tenth separately for straight and turning patterns', () => {
    const layout = harmonicaLayout()
    const { families } = evaluateHarmonicaLayout(layout).keys[0]!
    for (const family of ['steps', 'turns'] as const) {
      const metric = families.find(f => f.family === family)!
      const paths = harmonicaBenchmarkPhrases(0)[family]
      const expanded = paths.flatMap(p => {
        expect(new Set(p).size === 5).toBe(family === 'steps')
        const { cost } = measureHarmonicaPhrase(p.map(midi => layout.filter(action => action.midi === midi)))
        return Array<number>(Math.round(phraseImportance(p, 0) * 25)).fill(cost)
      })
      const avg = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / a.length
      expect(metric.averageCost).toBeCloseTo(avg(expanded))
      const tail = Math.min(...[...new Set(expanded)].map(c => c + 10 * avg(expanded.map(v => Math.max(0, v - c)))))
      expect(metric.tailCost).toBeCloseTo(tail)
    }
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
      const tonalCount = max.keys.flatMap(key => key.families.slice(1)).reduce((n, f) => n + f.phrases, 0)
      expect(tonalCount + max.keys[0]!.families[0]!.phrases).toBe(full ? 2648 : 2102)
    }
  })

  it('covers C4 through Db7 with a strict four-hole cycle and semitone slides', () => {
    const layout = harmonicaLayout('periodic')
    expect(new Set(layout.map(action => action.midi))).toEqual(new Set(Array.from({ length: 38 }, (_, i) => 60 + i)))
    for (const action of layout.filter(a => !a.pressed)) {
      expect(layout).toContainEqual({ ...action, pressed: true, midi: action.midi + 1 })
    }
    const assessment = evaluateHarmonicaLayout(layout, true)
    expect(assessment.score).toBeCloseTo(40.453146991332, 8)
    for (const action of layout.filter(a => a.hole <= 8)) {
      expect(layout).toContainEqual({ ...action, hole: action.hole + 4, midi: action.midi + 12 })
    }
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
        expect(key.families.map(item => item.family)).toEqual(['chromatic', 'thirds', 'turns', 'steps'])
        const [half, third, turns, steps] = key.families
        for (const metric of ['score', 'flexibility'] as const) {
          expect(key[metric]).toBeCloseTo((half[metric] + 5 * third[metric] + 10 * turns[metric] + 16 * steps[metric]) / 32)
        }
        expect(key.families.every(family => family.tailCost >= family.averageCost && family.score <= 10 * family.burden)).toBe(true)
      }
    }
  })

  it('scores each physical fingering independently and uses the same edge contexts in the common range', () => {
    for (const tuning of ['standard', 'c6', 'diminished', 'full-blow-draw', 'max', 'periodic'] as const) {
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
