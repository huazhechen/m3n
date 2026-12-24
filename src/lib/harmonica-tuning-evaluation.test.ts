import { describe, expect, it } from 'vitest'
import { harmonicaDifficultyBand, harmonicaSectorColor } from './harmonica-diagram'
import { harmonicaLayout, pitchLabel, type HarmonicaAction } from './harmonica-scales'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, harmonicaBenchmarkPhrases, harmonicaChordWindows, harmonicaPositionContinuity, HARMONICA_PATTERN_FAMILIES, measureHarmonicaPhrase, phraseImportance } from './harmonica-tuning-evaluation'

const start: HarmonicaAction = { hole: 2, breath: 'blow', pressed: false, midi: 64 }
const end: HarmonicaAction = { ...start, midi: 67 }
const middle: HarmonicaAction = { ...start, hole: 1, midi: 65 }

describe('harmonica tuning benchmark', () => {
  it('classifies raw scores before rounding at 48 and 72', () => {
    expect([0, 47.99, 48, 71.99, 72, 104].map(harmonicaDifficultyBand)).toEqual([0, 0, 1, 1, 2, 2])
  })

  it('shades from dark green through yellow to dark red without jumps at the band edges', () => {
    const rgb = (score: number) => [1, 3, 5].map(i => parseInt(harmonicaSectorColor(score).slice(i, i + 2), 16))
    for (const edge of [48, 72]) expect(rgb(edge - .001)).toEqual(rgb(edge + .001))
    expect(rgb(5)[0]!).toBeLessThan(rgb(40)[0]!)
    expect(rgb(60)[2]!).toBeLessThan(rgb(60)[1]!)
    expect(rgb(120)[1]!).toBeLessThan(rgb(80)[1]!)
    expect(harmonicaSectorColor(150)).toBe(harmonicaSectorColor(128))
  })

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

  it.each([
    ['standard', 60, 98, [225, 2241, 7512]],
    ['c6', 60, 98, [225, 2241, 7512]],
    ['max', 60, 98, [225, 2241, 7512]],
    ['diminished', 60, 96, [211, 2115, 7064]],
    ['periodic', 60, 95, [204, 2052, 6840]],
    ['full-blow-draw', 64, 94, [169, 1737, 5720]],
  ] as const)('uses the complete playable range for %s', (tuning, low, high, expected) => {
    const result = evaluateHarmonicaTuning(tuning)
    expect(result.range).toEqual({ low, high, pitches: high - low + 1 })
    expect(expected).toEqual(HARMONICA_PATTERN_FAMILIES.map((_, index) =>
      result.keys.reduce((sum, key) => sum + key.families[index]!.phrases, 0)))
    const pitches = new Set<number>()
    for (const key of result.keys) {
      const paths = harmonicaBenchmarkPhrases(key.key, [low, high])
      for (const family of key.families) {
        const phrases = paths[family.family]
        expect(phrases).toHaveLength(family.phrases)
        const unique = new Set<string>()
        for (const phrase of phrases) {
          unique.add([phrase.join(), [...phrase].reverse().join()].sort()[0]!)
          for (const pitch of phrase) pitches.add(pitch)
        }
        expect(unique.size).toBe(phrases.length)
      }
    }
    expect(pitches).toEqual(new Set(harmonicaLayout(tuning).map(action => action.midi)))
  })

  it('rejects an incomplete chromatic range', () => {
    expect(() => evaluateHarmonicaLayout(harmonicaLayout().filter(a => a.midi !== 64))).toThrow(RangeError)
  })

  it('covers all 16 step and 64 mixed contours up to reversal', () => {
    const { steps, turns, mixed } = harmonicaBenchmarkPhrases(0, [60, 72])
    const scale = [60, 62, 64, 65, 67, 69, 71, 72]
    expect(turns).toContainEqual([60, 62, 64, 62, 60])
    expect(turns).toContainEqual([60, 62, 60, 62, 60])
    expect(mixed).toContainEqual([60, 64, 62, 64, 65])
    expect(mixed).not.toContainEqual([60, 62, 64, 67, 64])
    for (const family of [steps, turns, mixed]) {
      const contours = new Set<string>()
      for (const phrase of family) {
        expect(phrase).toHaveLength(5)
        const indices = phrase.map(pitch => scale.indexOf(pitch))
        const deltas = indices.slice(1).map((value, i) => value - indices[i]!)
        expect(deltas.map(Math.abs).sort()).toEqual([1, 1, 1, family === mixed ? 2 : 1])
        if (family !== mixed) expect(new Set(deltas).size).toBe(family === steps ? 1 : 2)
        contours.add(deltas.join())
        contours.add(deltas.reverse().map(d => -d).join())
      }
      expect(contours.size).toBe(family === mixed ? 64 : family === steps ? 2 : 14)
    }
  })

  it('reproduces the F major mixed phrase and family aggregation in the paper', () => {
    const layout = harmonicaLayout()
    const pitches = [69, 70, 72, 76, 74]
    expect(harmonicaBenchmarkPhrases(5, [60, 98]).mixed).toContainEqual(pitches)
    expect(phraseImportance(pitches, 5)).toBeCloseTo(1.08)
    const result = measureHarmonicaPhrase(pitches.map(p => layout.filter(a => a.midi === p)))
    expect(result.total).toBe(28)
    expect(result.flexibility).toBeCloseTo(1 / 6)
    expect(result.adjustedCost).toBeCloseTo(6.916667, 5)
    const key = evaluateHarmonicaLayout(layout).keys[5]!
    expect(key.families.map(f => f.phrases)).toEqual([19, 189, 634])
    for (const f of key.families) {
      expect(f.linearScore).toBeCloseTo(10 * (2 * f.adjustedAverageCost + f.adjustedTailCost) / 3, 9)
      expect(f.score).toBeCloseTo(f.linearScore ** 2 / 90)
    }
    expect(key.score).toBeCloseTo(36.513074, 4)
  })

  it('squares each family before applying the 4:2:1 mix', () => {
    for (const tuning of ['standard', 'full-blow-draw'] as const) {
      const result = evaluateHarmonicaTuning(tuning)
      for (const key of result.keys) {
        const [s, r, m] = key.families.map(f => f.linearScore)
        expect(key.score).toBeCloseTo((4 * s ** 2 + 2 * r ** 2 + m ** 2) / (7 * 90), 9)
      }
      if (tuning === 'standard') expect(result.worstKey.score).toBeCloseTo(122.264109, 5)
      else expect(Math.min(...result.keys.map(key => key.score))).toBeCloseTo(5.191493, 5)
    }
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
      const paths = harmonicaBenchmarkPhrases(0, [60, 98])[family]
      const expanded = paths.flatMap(p => {
        expect(new Set(p).size === 5).toBe(family === 'steps')
        const { cost } = measureHarmonicaPhrase(p.map(midi => layout.filter(action => action.midi === midi)))
        return Array<number>(Math.round(phraseImportance(p, 0) * 25)).fill(cost)
      })
      const avg = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / a.length
      expect(metric.averageCost).toBeCloseTo(avg(expanded))
      const tail = Math.min(...[...new Set(expanded)].map(c => c + 10 * avg(expanded.map(v => Math.max(0, v - c)))))
      expect(metric.tailCost).toBeCloseTo(tail)
      expect(metric.burden).toBeCloseTo((2 * avg(expanded) + tail) / 3, 9)
    }
  })

  it('shares the extended final hole across all solo variants', () => {
    for (const tuning of ['standard', 'c6', 'max'] as const) {
      const layout = harmonicaLayout(tuning)
      expect(layout.filter(action => action.hole === 12).map(action => action.midi)).toEqual([96, 97, 95, 98])
      expect(new Set(layout.map(action => action.midi))).toEqual(new Set(Array.from({ length: 39 }, (_, i) => 60 + i)))
    }
  })

  it('uses consistent absolute names and matches the recommended layout', () => {
    expect([73, 85, 97].map(pitchLabel)).toEqual(['D♭5', 'D♭6', 'D♭7'])
    expect(evaluateC6Swaps([2, 6, 10]).keys).toEqual(evaluateHarmonicaTuning('max').keys)
  })

  it('covers C4 through B6 on Cm7 with a strict four-hole cycle and semitone slides', () => {
    const layout = harmonicaLayout('periodic')
    expect(new Set(layout.map(action => action.midi))).toEqual(new Set(Array.from({ length: 36 }, (_, i) => 60 + i)))
    expect(layout.filter(a => !a.pressed && a.hole <= 4).map(a => a.midi)).toEqual([60, 62, 63, 64, 67, 66, 70, 68])
    for (let hole = 1; hole < 12; hole++) {
      const pitches = (h: number) => layout.filter(a => a.hole === h).map(a => a.midi)
      expect(Math.max(...pitches(hole))).toBeLessThanOrEqual(Math.min(...pitches(hole + 1)))
    }
    for (const action of layout.filter(a => !a.pressed)) {
      expect(layout).toContainEqual({ ...action, pressed: true, midi: action.midi + 1 })
    }
    const assessment = evaluateHarmonicaLayout(layout)
    expect(assessment.score).toBeCloseTo(17.881577382514, 8)
    for (const action of layout.filter(a => a.hole <= 8)) {
      expect(layout).toContainEqual({ ...action, hole: action.hole + 4, midi: action.midi + 12 })
    }
  })

  it.each([
    ['standard', 8, 6],
    ['c6', 10, 6],
    ['max', 4, 0],
    ['periodic', 6, 3],
  ] as const)('counts adjacent slide-out thirds for %s across both breaths', (tuning, minor, major) => {
    const intervals = harmonicaChordWindows(harmonicaLayout(tuning))
      .filter(window => !window.pressed && window.pitches.length === 2)
      .map(({ pitches }) => pitches[1]! - pitches[0]!)
    expect(intervals).toHaveLength(22)
    expect(intervals.filter(interval => interval === 3)).toHaveLength(minor)
    expect(intervals.filter(interval => interval === 4)).toHaveLength(major)
  })

  it('exchanges only the second hole in each C6 octave for C6S', () => {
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
        expect(key.families.map(item => item.family)).toEqual(['steps', 'turns', 'mixed'])
        const [steps, turns, mixed] = key.families
        for (const metric of ['score', 'flexibility'] as const) {
          expect(key[metric]).toBeCloseTo((4 * steps[metric] + 2 * turns[metric] + mixed[metric]) / 7)
        }
        expect(key.families.every(family => family.tailCost >= family.averageCost && family.linearScore <= 10 * family.burden)).toBe(true)
      }
    }
  })

  it('scores each physical fingering independently and uses all playable neighbors up to each layout boundary', () => {
    for (const tuning of ['standard', 'c6', 'diminished', 'full-blow-draw', 'max', 'periodic'] as const) {
      const colors = harmonicaPositionContinuity(harmonicaLayout(tuning))
      expect(colors).toHaveLength(48)
      expect(colors.every(value => Number.isFinite(value.cost) && value.contexts > 0)).toBe(true)
      const pitches = colors.map(c => c.action.midi)
      const low = Math.min(...pitches), high = Math.max(...pitches)
      for (const { action, contexts } of colors) {
        const edge = Math.min(action.midi - low, high - action.midi)
        expect(contexts).toBe(edge === 0 ? 3 : edge === 1 ? 6 : 10)
      }
    }
    const c5 = harmonicaPositionContinuity(harmonicaLayout('standard')).filter(value => value.action.midi === 72)
    expect(c5).toHaveLength(3)
    expect(new Set(c5.map(value => value.cost)).size).toBeGreaterThan(1)
  })
})
