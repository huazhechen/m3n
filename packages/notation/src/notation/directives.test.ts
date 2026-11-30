import { describe, expect, it, vi } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { parseM3NDocument } from '../m3n-direct.js'
import { formatM3N } from '../m3n-format.js'
import { parseLyricItems } from './lyrics.js'
import { m3nDirectiveCompletions } from './completions.js'
import * as syntax from './syntax-tree.js'

describe('quoted text directives', () => {
  it('decodes escapes and protects braces, comments and music-like text through formatting', () => {
    const source = String.raw`{title="A } // B"}{note="say \"hi\" \\ path"}{2/4}
N: {text="(1  2) | } //"}{expression="dolce"}1 2 ||| // comment`
    const document = parseM3NDocument(source)
    expect(document.title).toBe('A } // B')
    expect(document.note).toBe('say "hi" \\ path')
    const event = document.parts.get('score')!.melody[0]!.events[0]!
    expect(event.text).toBe('(1  2) | } //')
    expect(event.expression).toBe('dolce')
    expect(analyzeM3N(source).diagnostics).toEqual([])
    const formatted = formatM3N(source)
    expect(parseM3NDocument(formatted).title).toBe(document.title)
    expect(formatted).toContain('{text="(1  2) | } //"}')
    expect(formatM3N(formatted)).toBe(formatted)
  })
  it.each(['plain', '"bad\\n"', '"bad\\q"', '"ok"tail', "'single'"])('rejects invalid text %s', value => {
    expect(analyzeM3N(`{title=${value}}{1/4}\nN: 1 |||`).diagnostics.some(item => item.severity === 'error')).toBe(true)
  })
  it('recovers subsequent rows after an unterminated string', () => {
    const result = analyzeM3N('{title="unfinished}\n{1/4}\nN: 1 |||')
    expect(result.diagnostics.some(item => item.severity === 'error')).toBe(true)
    expect(result.score.parts.get('score')!.melody[0]!.events).toHaveLength(1)
  })
})

describe('lyric ranges', () => {
  it('skips alignment bars without shifting source positions', () => {
    const source = '{1/4}\nN: 1 | 2 |||\nL: 春 | 风'
    const items = parseM3NDocument(source).lyrics[0]!.syllables
    expect(items.map(item => source.slice(item.sourceStart, item.sourceEnd))).toEqual(['春', '风'])
    expect(parseLyricItems('(春|风)', 0)[0]!.text).toBe('春|风')
  })
  it('keeps punctuation with its syllable when inserting alignment bars', () => {
    const source = '{1/4}\nN: 1 | 2 |||\nL: 风，来'
    expect(formatM3N(source)).toContain('L: 风， | 来')
  })
})

it('offers quoted text, valid crossing closes and actual section names', () => {
  expect(m3nDirectiveCompletions('{ti', 3).find(item => item.label === 'title=""')?.cursorOffset).toBe(7)
  const source = '{4/4}\nN: {lg}1 {cresc}2 {/lg}3 {'
  const labels = m3nDirectiveCompletions(source, source.length).map(item => item.label)
  expect(labels).toContain('/cresc')
  expect(labels).not.toContain('/lg')
  const order = '{order=A,\n===A\nN: 1\n===B\nN: 2'
  expect(m3nDirectiveCompletions(order, 9).map(item => item.label)).toEqual(['order=A,A', 'order=A,B'])
})


it('reuses matching analysis for completion and falls back once after an edit', () => {
  const source = '{1/4}\nN: {lg}1{/lg} | {cresc}2 {'
  const analysis = analyzeM3N(source)
  const expected = m3nDirectiveCompletions(source, source.length)
  const parse = vi.spyOn(syntax, 'parseM3NSyntaxTree')
  try {
    expect(m3nDirectiveCompletions(source, source.length, analysis.syntaxTree)).toEqual(expected)
    expect(parse).not.toHaveBeenCalled()
    const changed = source.replace('{cresc}', '{dim}')
    expect(m3nDirectiveCompletions(changed, changed.length, analysis.syntaxTree).map(item => item.label)).toContain('/dim')
    expect(parse).toHaveBeenCalledTimes(1)
  } finally { parse.mockRestore() }
})

it.each(['{title="a {b', '// {ti', String.raw`{1/4}
N: 1 |||
L: \{ti`])('does not offer music directives inside literal text: %s', source => {
  expect(m3nDirectiveCompletions(source, source.length)).toEqual([])
})

it('ignores interval closes after the completion cursor', () => {
  const source = '{1/4}\nN: {lg}1 { {/lg} |||'
  const position = source.indexOf(' { ') + 2
  expect(m3nDirectiveCompletions(source, position).map(item => item.label)).toContain('/lg')
})

it('keeps prefix and postfix targets consistent with their musical attachment', () => {
  const source = '{2/4}\nN: 1{sfz}[1 3 5:h]{arp} |||'
  const analysis = analyzeM3N(source)
  expect(analysis.diagnostics).toEqual([])
  const events = analysis.score.parts.get('score')!.melody[0]!.events
  expect(events[0]!.prefix).toBeUndefined()
  expect(events[1]).toMatchObject({ prefix: 'sfz', postfixes: ['arp'] })
  expect(analyzeM3N('{1/4}\nN: {sfz}0 |||').diagnostics.some(item => item.message.includes('sfz 后方第一个元素'))).toBe(true)
  expect(analyzeM3N('{1/4}\nN: 1{arp} |||').diagnostics.some(item => item.message.includes('琶音只能附在和音组之后'))).toBe(true)
})


it.each(['accel', 'rit'])('uses the same decimal target rule in parsing and diagnostics for %s', name => {
  for (const target of ['1e2', '1.0', '+120', '0x78', '1.5', '0', '-1', '9007199254740992', '120=1', ' 120', '120 ', '']) {
    const source = `{1/4}\nN: {${name}=${target}}1{/${name}} |||`
    const analysis = analyzeM3N(source)
    const diagnostic = analysis.diagnostics.find(item => item.code === 'M3N_DIRECTIVE_INVALID_TEMPO_TARGET')
    expect(diagnostic, target).toBeDefined()
    expect(diagnostic?.location?.measure).toBe(1)
    expect(analysis.score.intervals, target).toEqual([])
  }
  const analysis = analyzeM3N(`{2/4}\nN: {${name}=120}1 2{/${name}} |||`)
  expect(analysis.diagnostics).toEqual([])
  expect(analysis.score.intervals[0]).toMatchObject({ kind: name, tempoTarget: 120 })
})
