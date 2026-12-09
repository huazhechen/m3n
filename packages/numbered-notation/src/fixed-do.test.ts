import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { layoutNativeScore, NativeLayoutTask } from './native-layout.js'
import { NumberedTextMeasurementCache } from './native-measure.js'
import { fixedDoPitch } from './numbered-pitch.js'
import { numberedPitchRange } from './pitch-range.js'
import { PreparedNumberedNotationScore } from './native-score.js'

const options = { width: 640, paged: false, fixedDo: true }
const spellings = (layout: ReturnType<typeof layoutNativeScore>) => layout.projection.glyphs.filter(g => !g.sustain).map(g => g.pitches.map(p => `${p.accidental}${p.degree}:${p.octave}`).join(','))

it('spells all twelve pitch classes using C-based digits and sharps, across octave boundaries', () => {
  expect(Array.from({ length: 12 }, (_, transpose) => fixedDoPitch('c:4', transpose)))
    .toEqual(['1', '#1', '2', '#2', '3', '4', '#4', '5', '#5', '6', '#6', '7'])
  expect(fixedDoPitch('c:4', -1)).toBe('7,')
  expect(fixedDoPitch('b:4', 1)).toBe("1'")
  expect(fixedDoPitch('e:4:f')).toBe('#2')
})

it('resolves carried alterations, chords, tuplets, grace notes, bass and register without changing source or playback', () => {
  const document = parseM3NDocument('{key=Db5}{6/4}\nN: (1 1= 1 1#) [135:h] [1 0 3:3]{ac(7d)} |||\nB: 1d^ 2d^ 3d 4d |')
  const before = structuredClone(document), performance = compileScorePerformance(document)
  const layout = layoutNativeScore(document, options)
  const melody = layout.projection.glyphs.filter(g => g.staff === 'melody' && !g.sustain)
  expect(melody.slice(0, 4).map(g => g.pitches[0])).toEqual([
    { degree: '1', accidental: '♯', octave: 1 },
    { degree: '1', accidental: '♯', octave: 1 },
    { degree: '1', accidental: '♯', octave: 1 },
    { degree: '2', accidental: '', octave: 1 },
  ])
  expect(melody.find(g => g.event?.kind === 'chord')!.pitches.map(p => p.degree)).toEqual(['2', '4', '5'])
  expect(melody.filter(g => g.event?.kind === 'tuplet').map(g => g.pitches[0]!.degree)).toEqual(['2', '0', '4'])
  expect(melody.find(g => g.graces.length)!.graces[0]).toMatchObject({ degree: '1', accidental: '', octave: 1 })
  expect(layout.projection.glyphs.find(g => g.staff === 'bass')!.pitches[0]).toEqual({ degree: '1', accidental: '♯', octave: 0 })
  expect(document).toEqual(before)
  expect(compileScorePerformance(document)).toEqual(performance)
  const shifted = layoutNativeScore(document, { ...options, transpose: -1 })
  expect(shifted.projection.glyphs[0]!.pitches[0]).toEqual({ degree: '1', accidental: '', octave: 1 })
  expect(numberedPitchRange(document, { fixedDo: true, transpose: -1 })).toEqual(['7', "5'"])
})

it.each([
  '{key=C}{2/4}{order=A,A@Db5}\n===A\nN: 1 2 |||\nL1: 春天\nL2: 秋天',
  '{key=C}{2/4}\nN: ||: {key=C,Db5}1 2 :|||\nL1: 春天\nL2: 秋天',
])('unfolds changing absolute pitches with visit lyrics and original playback identities: %s', source => {
  const document = parseM3NDocument(source), before = structuredClone(document)
  const layout = layoutNativeScore(document, options)
  expect(spellings(layout)).toEqual(['1:0', '2:0', '♯1:1', '♯2:1'])
  expect(layout.projection.glyphs.map(g => g.xmlId)).toEqual(['m3n-e-1', 'm3n-e-2', 'm3n-e-1', 'm3n-e-2'])
  expect(layout.projection.glyphs.map(g => g.passes)).toEqual([[1], [1], [2], [2]])
  expect(layout.projection.glyphs.map(g => g.lyrics.get(0)?.texts.join(''))).toEqual(['春', '天', '秋', '天'])
  expect(layout.projection.glyphs.flatMap(g => g.controls).filter(c => c.kind === 'key')).toEqual([])
  expect(document).toEqual(before)
})

it('keeps same-key repeats compact and isolates fixed-do width preparations from movable-do', () => {
  const document = parseM3NDocument('{key=D}{2/4}\nN: ||: 1 2 :|||')
  const layoutTask = new NativeLayoutTask(), textMeasurementCache = new NumberedTextMeasurementCache()
  const fixed = layoutNativeScore(document, { ...options, layoutTask, textMeasurementCache })
  expect(spellings(fixed)).toEqual(['2:0', '3:0'])
  const movable = layoutNativeScore(document, { ...options, layoutTask, textMeasurementCache, fixedDo: false })
  expect(spellings(movable)).toEqual(['1:0', '2:0'])
  const measured = PreparedNumberedNotationScore.measure(document, { ...options, layoutTask, textMeasurementCache })
  const reference = new PreparedNumberedNotationScore(document, options)
  expect(measured.renderPaged()).toEqual(reference.renderPaged())
  expect(measured.renderContinuous()).toEqual(reference.renderContinuous())
})
