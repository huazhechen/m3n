import { describe, expect, it } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { formatM3N } from '../m3n-format.js'
import { compileScorePerformance } from '../performance.js'
import { unfoldScorePerformance } from './performance-order.js'
import { engravedScoreIntervals, engravedScoreTies } from './ending-connections.js'

const branched = '{2/4}\nN: {lg}1 2~ |\nL: 甲乙\n---V1\nN: 2 3{/lg} :||\nL: 丙\n---V2\nN: 2 4{/lg} |||\nL: 丁'
describe('connections from a common phrase into alternate endings', () => {
  it('forks both slurs and ties without taking the previous house as the next source', () => {
    const a = analyzeM3N(branched)
    expect(a.diagnostics).toEqual([])
    const measures = a.score.parts.get('score')!.melody
    const [common, first, second] = measures
    expect(a.score.intervals.map(i => [i.start, i.endStart])).toEqual([
      [common!.events[0]!.sourceStart, first!.events[1]!.sourceStart],
      [common!.events[0]!.sourceStart, second!.events[1]!.sourceStart],
    ])
    expect(engravedScoreIntervals(a.score).map(i => [!!i.openStart, !!i.openEnd])).toEqual([[false, false], [true, false]])
    expect(engravedScoreTies(measures).map(i => [!!i.openStart, !!i.openEnd])).toEqual([[false, false], [true, false]])
    expect([first, second].map(m => m!.events.map(e => a.interaction.lyricsByEvent.get(e)?.map(l => l.text).join(''))))
      .toEqual([['', '丙'], ['', '丁']])
    expect(compileScorePerformance(a.score).notes.map(n => [n.start, n.end, n.pitch])).toEqual([
      [0, 1, 60], [1, 3, 62], [3, 4, 64], [4, 5, 60], [5, 7, 62], [7, 8, 65],
    ])
    const unfolded = unfoldScorePerformance(a.score)
    expect(unfolded.intervals).toHaveLength(2)
    expect(unfolded.intervals.every(i => i.branch === undefined)).toBe(true)
    const formatted = formatM3N(branched)
    expect(analyzeM3N(formatted).diagnostics).toEqual([])
    expect(compileScorePerformance(analyzeM3N(formatted).score)).toEqual(compileScorePerformance(a.score))
  })

  it('validates every tie target, including a different octave in a later house', () => {
    expect(analyzeM3N(branched.replace('N: 2 4', 'N: 2e 4')).diagnostics.some(d => d.code === 'M3N_TIE_TARGET_MISMATCH')).toBe(true)
  })

  it.each(['{rest=1}', '{interlude}'])('rejects a tie into a silent house: %s', rest => {
    const source = `{2/4}\nN: 1 2~ |\n---V1\nN: ${rest} :||\n---V2\nN: 2 3 |||`
    expect(analyzeM3N(source).diagnostics.some(d => d.code === 'M3N_TIE_TARGET_MISMATCH')).toBe(true)
  })

  it('requires each inherited slur to close and rejects a close without a shared opening', () => {
    for (const source of [branched.replace('3{/lg}', '3'), branched.replace('4{/lg}', '4')])
      expect(analyzeM3N(source).diagnostics.some(d => d.code === 'M3N_DIRECTIVE_UNCLOSED')).toBe(true)
    expect(analyzeM3N(branched.replace('{lg}', '')).diagnostics.some(d => d.code === 'M3N_DIRECTIVE_UNMATCHED_CLOSE')).toBe(true)
  })

  it('restores nested slurs independently, then starts a fresh local house group', () => {
    const source = '{2/4}\nN: {lg}1 {lg}2 |\n---V1\nN: 3{/lg} 4{/lg} |\n---V2\nN: 5{/lg} 6{/lg} |\n---\nN: {lg}2 3 |\n---V1\nN: 4 5{/} :||\n---V2\nN: 6 7{/} |||'
    const a = analyzeM3N(source)
    expect(a.diagnostics).toEqual([])
    expect(a.score.intervals).toHaveLength(6)
    expect(engravedScoreIntervals(a.score)).toHaveLength(6)
  })

  it('keeps bass branch closures separate from melody closures', () => {
    const source = '{2/4}\nN: {lg}1 2 |\nB: {lg}1d 2d~ |\n---V1\nN: 3 4{/} :||\nB: 2d 3d{/} |\n---V2\nN: 5 6{/} |||\nB: 2d 4d{/} |'
    const a = analyzeM3N(source)
    expect(a.diagnostics).toEqual([])
    expect(a.score.intervals).toHaveLength(4)
    expect(compileScorePerformance(a.score).notes.filter(n => n.channel === 1).map(n => [n.start, n.end, n.pitch]))
      .toEqual([[0, 1, 48], [1, 3, 50], [3, 4, 52], [4, 5, 48], [5, 7, 50], [7, 8, 53]])
  })
})
