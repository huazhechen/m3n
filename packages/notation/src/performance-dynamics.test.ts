import { expect, it } from 'vitest'
import { analyzeM3N, compileScorePerformance, DEFAULT_PLAYBACK_VELOCITY } from './index.js'

function compile(source: string) {
  const analysis = analyzeM3N(source)
  expect(analysis.diagnostics.filter(diagnostic => diagnostic.severity === 'error')).toEqual([])
  return compileScorePerformance(analysis.score, analysis.semantics)
}
it('inherits printed levels per voice and keeps unmarked music at the louder default', () => {
  const performance = compile('{4/4}\nN: 1 {p}2 3 {f}4 | 5 6 7 1e |||\nB: 1d^^ | {pp}1d^^ |')
  expect(performance.notes.filter(note => note.channel === 0).map(note => note.velocity)).toEqual([96, 60, 60, 102, 102, 102, 102, 102])
  expect(performance.notes.filter(note => note.channel === 1).map(note => note.velocity)).toEqual([DEFAULT_PLAYBACK_VELOCITY, 48])
})
it('interpolates crescendos and diminuendos through rests to explicit targets and carries their endpoint', () => {
  const performance = compile('{4/4}\nN: {p}{cresc}1 0 3 4{/} | {f}{dim=text}5 6 7 1e{/} | {p}2e 0 3e 4e |||')
  expect(performance.notes.map(note => note.velocity)).toEqual([60, 81, 92, 102, 92, 81, 71, 60, 60, 60])
  expect(compile('{4/4}\nN: {cresc}1 2 3 4{/} | 5 6 7 1e |||').notes.map(note => note.velocity)).toEqual([96, 100, 104, 108, 112, 112, 112, 112])
})
it('repeats written dynamics without leaking a later forte into an unmarked repeat entry', () => {
  const performance = compile('{4/4}\nN: ||: 1 2 3 4 | {f}5 6 7 1e :|||')
  expect(performance.notes.map(note => note.velocity)).toEqual([96, 96, 96, 96, 102, 102, 102, 102, 96, 96, 96, 96, 102, 102, 102, 102])
})
it('applies accents locally, preserves tie attacks, and interpolates tuplets and ornaments', () => {
  expect(compile('{4/4}\nN: {p}{sfz}1 2{str} 3~ 3 |||').notes.map(note => note.velocity)).toEqual([78, 72, 60])
  const tuplets = compile('{4/4}\nN: {p}{cresc}([1 2 3:2]) 4 5 6{/} | {f}1^^ |||')
  expect(tuplets.notes.slice(0, 3).map(note => note.velocity)).toEqual([60, 64, 67])
  const trill = compile('{4/4}\nN: {p}{cresc}1{tr} 2 3 4{/} | {f}5^^ |||')
  expect(trill.notes[0]!.velocity).toBe(60)
  expect(trill.notes[6]!.velocity).toBeGreaterThan(60)
  expect(trill.notes.every(note => note.velocity >= 1 && note.velocity <= 127)).toBe(true)
})
