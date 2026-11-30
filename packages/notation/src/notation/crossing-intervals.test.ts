import { describe, expect, it } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { formatM3N } from '../m3n-format.js'
import { compileScorePerformance } from '../performance.js'

const intervalSummary = (source: string) => {
  const analysis = analyzeM3N(source)
  const events = analysis.score.parts.get('score')!.melody.flatMap(measure => measure.events)
  return { analysis, intervals: analysis.score.intervals.map(interval => ({ kind: interval.kind,
    first: events.findIndex(event => event.sourceStart === interval.start),
    last: events.findIndex(event => event.sourceStart === interval.endStart) })) }
}

describe('independent named intervals', () => {
  it.each(['cresc', 'decres', 'dim', '8va', '8vb', 'inst', 'accel=120', 'rit=60'])(
    'closes a slur across %s and leaves the anonymous close attached to the remaining interval', directive => {
      const source = `{4/4}\nN: {lg}1 {${directive}}2 3{/lg} 4{/} |||`
      const { analysis, intervals } = intervalSummary(source)
      expect(analysis.diagnostics).toEqual([])
      expect(intervals).toEqual([{ kind: 'lg', first: 0, last: 2 },
        { kind: directive.split('=')[0] === 'dim' ? 'decres' : directive.split('=')[0], first: 1, last: 3 }])
      const formatted = formatM3N(source)
      expect(intervalSummary(formatted).intervals).toEqual(intervals)
      expect(compileScorePerformance(analyzeM3N(formatted).score)).toEqual(compileScorePerformance(analysis.score))
      expect(formatM3N(formatted)).toBe(formatted)
    })

  it('keeps same-type closures nested without interval identifiers', () => {
    const { analysis, intervals } = intervalSummary('{4/4}\nN: {lg}1 {lg}2 3{/lg} 4{/lg} |||')
    expect(analysis.diagnostics).toEqual([])
    expect(intervals).toEqual([{ kind: 'lg', first: 0, last: 3 }, { kind: 'lg', first: 1, last: 2 }])
  })

  it('does not use aliases to cross intervals of the same kind', () => {
    const { analysis } = intervalSummary('{4/4}\nN: {dim}1 {decres}2 3{/dim} 4{/decres}{/dim} |||')
    expect(analysis.diagnostics.map(item => item.code)).toContain('M3N_DIRECTIVE_MISMATCHED_CLOSE')
    expect(analysis.diagnostics.map(item => item.code)).not.toContain('M3N_DIRECTIVE_UNCLOSED')
  })

  it('ends octave and instrumental effects independently at the named endpoints', () => {
    const { analysis } = intervalSummary('{4/4}\nN: {8va}1 {inst}2{/8va} 3{/inst} 4 |||\nL: 一四')
    expect(analysis.diagnostics).toEqual([])
    const events = analysis.score.parts.get('score')!.melody[0]!.events
    expect(events.map(event => event.octaveShift)).toEqual([1, 1, 0, 0])
    expect(compileScorePerformance(analysis.score).notes.map(note => note.pitch)).toEqual([72, 74, 64, 65])
  })

  it('commits a named tempo endpoint while another interval remains open, including inherited bass settings', () => {
    const source = '{80qpm}{4/4}\nN: {accel=120}1 {lg}2 3{/accel} 4{/lg} |||\nB: 1d 2d 3d 4d |'
    const { analysis, intervals } = intervalSummary(source)
    expect(analysis.diagnostics).toEqual([])
    expect(intervals).toEqual([{ kind: 'accel', first: 0, last: 2 }, { kind: 'lg', first: 1, last: 3 }])
    for (const lane of ['melody', 'bass'] as const)
      expect(analysis.score.parts.get('score')![lane][0]!.events.map(event => event.tempo)).toEqual([80, 80, 80, 120])
  })

  it('matches the written dim name independently of its normalized decres meaning', () => {
    const { analysis, intervals } = intervalSummary('{4/4}\nN: {dim}1 {lg}2 3{/dim} 4{/lg} |||')
    expect(analysis.diagnostics).toEqual([])
    expect(intervals).toEqual([{ kind: 'decres', first: 0, last: 2 }, { kind: 'lg', first: 1, last: 3 }])
  })

  it('does not consume other intervals when a named close has no matching open interval', () => {
    const { analysis, intervals } = intervalSummary('{4/4}\nN: {lg}1 2{/cresc} 3 4{/} |||')
    expect(analysis.diagnostics.map(item => item.code)).toContain('M3N_DIRECTIVE_MISMATCHED_CLOSE')
    expect(analysis.diagnostics.map(item => item.code)).not.toContain('M3N_DIRECTIVE_UNCLOSED')
    expect(intervals).toEqual([{ kind: 'lg', first: 0, last: 3 }])
  })
})
