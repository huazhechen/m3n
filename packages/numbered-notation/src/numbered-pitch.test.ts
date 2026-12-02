import { compileScorePerformance,parseM3NDocument } from '@m3n/notation'
import { expect,it } from 'vitest'
import { numberedKeyLabel, transposedNumberedKeyLabel } from './numbered-pitch.js'
import { layoutNativeScore } from './native-layout.js'

it('uses 6=tonic for minor keys', () => {
  expect(numberedKeyLabel('Am')).toBe('6=A')
  expect(numberedKeyLabel('Bbm')).toBe('6=Bb')
})
it('preserves source and playback during numbered transposition', () => {
  const document = parseM3NDocument('{key=Am}{4/4}\nN: 6d 7d 1 2 | {key=Em}3 4 5# 6 |||')
  const before = structuredClone(document), performance = compileScorePerformance(document)
  const result = layoutNativeScore(document, { width: 800, paged: false, transpose: 1 })
  expect(result.projection.glyphs).toHaveLength(8)
  expect(result.projection.glyphs.some(g => g.pitches.some(p => p.accidental === '♯'))).toBe(true)
  expect(document).toEqual(before)
  expect(compileScorePerformance(document)).toEqual(performance)
})
it('scales every displayed tempo control without changing performance', () => {
  const document = parseM3NDocument('{4/4}{120qpm}\nN: 1 2 3 4 | {60qpm}5 6 7 1e |||')
  const before = compileScorePerformance(document)
  const result = layoutNativeScore(document, { width: 800, paged: false, tempoScale: 1.5 })
  expect(result.projection.glyphs.flatMap(g => g.controls).filter(c => c.kind === 'tempo').map(c => c.text)).toEqual(['90 BPM'])
  expect(compileScorePerformance(document)).toEqual(before)
})

it('prints key register anchors while leaving note and grace octave dots relative to the anchor', () => {
  const document = parseM3NDocument('{key=C}{2/4}\nN: 1 2 | {key=D5}1 2{ac(1)} | {key=D}1 2 |||')
  const result = layoutNativeScore(document, { width: 800, paged: false })
  expect(result.projection.glyphs.flatMap(g => g.controls).filter(c => c.kind === 'key').map(c => c.text)).toEqual(['1=D5', '1=D'])
  expect(result.projection.glyphs.flatMap(g => g.pitches.map(p => p.octave))).toEqual([0, 0, 0, 0, 0, 0])
  expect(result.projection.glyphs.flatMap(g => g.graces.map(p => p.octave))).toEqual([0])
})

it.each([['D5', 1, '1=Eb5'], ['C5', -1, '1=B4'], ['D5', 12, '1=D6'], ['Am5', 2, '6=B5']])('transposes explicit key anchor %s by %s', (key, transpose, label) => {
  expect(transposedNumberedKeyLabel(key as string, transpose as number)).toBe(label)
})
