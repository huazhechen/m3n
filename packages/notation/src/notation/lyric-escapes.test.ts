import { describe, expect, it } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { parseLyricItems, lyricBarOffsets } from './lyrics.js'
import { formatM3N } from '../m3n-format.js'
import { formatScoreDiagnostic } from './diagnostics.js'

describe('lyric escapes', () => {
  it('quotes punctuation as real alignment items with complete source ranges', () => {
    const source = String.raw`\%\+\_\|\/\(\)\\\{\}`
    const items = parseLyricItems(source, 7)
    expect(items.map(item => item.text)).toEqual(['%', '+', '_', '|', '/', '(', ')', '\\', '{', '}'])
    expect(parseLyricItems(String.raw`foo\-bar sing-ing`, 0).map(item => item.text)).toEqual(['foo-bar', 'sing', 'ing'])
    expect(items.every(item => item.kind === 'text' && item.sourceEnd - item.sourceStart === 2)).toBe(true)
    expect(items.map(item => source.slice(item.sourceStart - 7, item.sourceEnd - 7))).toEqual(['\\%', '\\+', '\\_', '\\|', '\\/', '\\(', '\\)', '\\\\', '\\{', '\\}'])
  })
  it('preserves escaped bars, comment markers, parentheses and placeholders when formatting', () => {
    const source = String.raw`{2/4}
N: 1 2 | 3 4 |||
L: \% \| | (\(\)\//) \\ // comment`
    const result = analyzeM3N(source)
    expect(result.diagnostics).toEqual([])
    const formatted = formatM3N(source)
    expect(analyzeM3N(formatted).diagnostics).toEqual([])
    expect(analyzeM3N(formatted).score.lyrics.map(block => block.syllables.map(item => item.text)))
      .toEqual(result.score.lyrics.map(block => block.syllables.map(item => item.text)))
    expect(formatM3N(formatted)).toBe(formatted)
    expect(lyricBarOffsets(String.raw`\| (a|b) | \// // |`)).toHaveLength(1)
  })
  it.each([String.raw`\q`, '\\'])('reports invalid escape %s at the exact character and written measure', lyric => {
    const source = `{1/4}\nN: 1 |\n---\nN: 2 |||\nL: ${lyric}`
    const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ESCAPE')!
    expect(diagnostic.location).toMatchObject({ measure: 2, line: 5 })
    expect(source.slice(diagnostic.range!.start, diagnostic.range!.end)).toBe(lyric)
    expect(formatScoreDiagnostic(diagnostic)).toContain('第 2 小节')
  })
})

it('locates melody and bass diagnostics after multi-rests and offers safe quote repairs', () => {
  const source = '{1/4}\nN: {rest=3} | 1 | {text=soft}2 |||\nB: {rest=3} | 1d | xx |||'
  const diagnostics = analyzeM3N(source).diagnostics
  const text = diagnostics.find(item => item.fixes?.length)!
  expect(text.location?.measure).toBe(5)
  const edit = text.fixes![0]!.edits[0]!
  expect(source.slice(0, edit.start) + edit.text + source.slice(edit.end)).toContain('{text="soft"}')
  expect(diagnostics.find(item => item.message.includes('xx'))?.location?.measure).toBe(5)
})


it('links interval diagnostics to the opening measure and suppresses derivative meter errors for malformed atoms', () => {
  const source = '{1/4}\nN: {lg}1 | {cresc}2{/dim} |||'
  const mismatch = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_DIRECTIVE_MISMATCHED_CLOSE')!
  expect(mismatch.location?.measure).toBe(2)
  expect(mismatch.related?.[0]?.message).toContain('第 2 小节')
  const diagnostics = analyzeM3N('{2/4}\nN: 1 xx |||').diagnostics
  expect(diagnostics.some(item => item.code === 'M3N_SOURCE_SYNTAX')).toBe(true)
  expect(diagnostics.some(item => item.code.startsWith('M3N_METER_'))).toBe(false)
})


it.each([['{interlude} |', 1], ['{rest=3} |', 4]])('locates lyrics after %s without inventing lyric bars', (prefix, measure) => {
  const source = `{1/4}\nN: ${prefix} 1 |||\nL: \\q`
  const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ESCAPE')!
  expect(diagnostic.location?.measure).toBe(measure)
  expect(diagnostic.message).toContain(`第 ${measure} 小节`)
  expect(formatScoreDiagnostic(diagnostic)).toBe(diagnostic.message)
})

it.each([
  ['1 | 2 | 3 |||', String.raw`春 风 \q`, 3],
  ['1~ | 1 | 2 |||', String.raw`春 \q`, 3],
  ['1~ | 1 | 2 |||', String.raw`春 +\q 风`, 2],
  ['1 | {inst}2{/inst} | 3 |||', String.raw`春 \q`, 3],
  ['{rest=3} | 1 | 2 |||', String.raw`春 \q`, 5],
  ['([1 2 3:2]) | 4 |||', String.raw`春 风 来 \q`, 2],
])('locates unbarred lyric items using engraved targets: %s', (melody, lyric, measure) => {
  const source = `{1/4}\nN: ${melody}\nL: ${lyric}`
  const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ESCAPE')!
  expect(diagnostic.location?.measure).toBe(measure)
})

it('locates numbered repeat lyrics independently', () => {
  const source = String.raw`{1/4}
N: ||: 1 | 2 :|||
L1: 春 \q
L2: 风 \q`
  const analysis = analyzeM3N(source)
  expect(analysis.diagnostics.filter(item => item.code === 'M3N_LYRIC_ESCAPE').map(item => item.location?.measure)).toEqual([2, 2])
})

it('limits a barred alignment warning to the affected lyric measure', () => {
  const source = '{1/4}\nN: 1 | 2 |||\nL: 春 | 风来'
  const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ALIGNMENT')!
  expect(diagnostic.location?.measure).toBe(2)
  expect(source.slice(diagnostic.range!.start, diagnostic.range!.end)).toBe('风来')
})

it('reports a range when an excess unbarred item has no musical target', () => {
  const source = String.raw`{1/4}
N: 1 | 2 |||
L: 春 风 \q`
  const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ESCAPE')!
  expect(diagnostic.location).toMatchObject({ measure: 1, measureEnd: 2 })
})


it('keeps a whole-phrase range when unbarred lyrics are missing items', () => {
  const source = '{1/4}\nN: 1 | 2 | 3 |||\nL: 春 // missing two syllables'
  const diagnostic = analyzeM3N(source).diagnostics.find(item => item.code === 'M3N_LYRIC_ALIGNMENT')!
  expect(diagnostic.location).toMatchObject({ measure: 1, measureEnd: 3 })
})
