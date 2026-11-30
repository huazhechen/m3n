import { describe, expect, it } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { parseM3NDocument } from '../m3n-direct.js'
import { formatM3N } from '../m3n-format.js'
import { parseLyricItems } from './lyrics.js'
import { m3nDirectiveCompletions } from './completions.js'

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
