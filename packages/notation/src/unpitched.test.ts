import { describe, expect, it } from 'vitest'
import { analyzeM3N } from './notation/analysis.js'
import { deriveScoreInteraction } from './notation/score-interaction.js'
import { resolveScorePitches } from './notation/score-rules.js'
import { formatM3N } from './m3n-format.js'
import { compileScorePerformance } from './performance.js'

// Synthetic rhythms only: keep score transcription outside functional tests.
describe('unpitched X rhythm', () => {
  it('retains attacks, lyrics and percussion playback time through repeats and transposition', () => {
    const source = '{key=F#}{transpose=5}{4/4}\nN: X. (X) ((X X X X)) 1 :|||\nL: 甲乙丙丁戊己庚'
    const analysis = analyzeM3N(source)
    expect(analysis.diagnostics).toEqual([])
    const part = analysis.score.parts.get('score')!
    const events = part.melody[0]!.events
    expect(events.slice(0, 6).every(event => event.unpitched && !event.pitches.length)).toBe(true)
    expect(events.map(event => event.beats)).toEqual([1.5, .5, .25, .25, .25, .25, 1])
    const pitches = resolveScorePitches(part.melody)
    expect(events.slice(0, 6).map(event => pitches.get(event))).toEqual(Array.from({ length: 6 }, () => []))
    expect([...deriveScoreInteraction(analysis.score).lyricsByEvent.values()].map(row => row[0]?.text)).toEqual(['甲', '乙', '丙', '丁', '戊', '己', '庚'])
    const performance = compileScorePerformance(analysis.score)
    expect(performance.notes.filter(note => note.channel === 9)).toHaveLength(12)
    expect(performance.notes.filter(note => note.channel === 9).every(note => note.pitch === 37)).toBe(true)
    expect(performance.notes.filter(note => note.channel === 0).map(note => [note.start, note.end])).toEqual([[3, 4], [7, 8]])
    expect(performance.elements).toHaveLength(14)
    const formatted = formatM3N(source)
    expect(analyzeM3N(formatted).diagnostics).toEqual([])
    expect(formatM3N(formatted)).toBe(formatted)
    expect(compileScorePerformance(analyzeM3N(formatted).score)).toEqual(performance)
  })

  it('supports long, dotted and nested X durations in melody and bass without a pitch range', () => {
    const source = '{4/4}\nN: {text="念白"}{8va}X^^{/} | X^. ((X X X X)) |||\nB: X^^ | X^^ |\nL: 甲 | 乙丙丁戊己'
    const { score, diagnostics } = analyzeM3N(source)
    expect(diagnostics).toEqual([])
    expect(compileScorePerformance(score).notes).toHaveLength(8)
    expect(compileScorePerformance(score).notes.every(note => note.channel === 9 && note.pitch === 37)).toBe(true)
    expect(compileScorePerformance(score).elements).toHaveLength(8)
  })

  it.each(['X#', 'Xb', 'X=', 'Xe', 'Xd', 'X~', 'X{tr}', 'X{ac(1)}', '{sfz}X', '[X 1:h]', '[X 1:2]', '1{ac(X)}', 'x'])('rejects pitch-only syntax or unsupported group use: %s', atom => {
    expect(analyzeM3N(`{1/4}\nN: ${atom} |||`).diagnostics.length).toBeGreaterThan(0)
  })
})
