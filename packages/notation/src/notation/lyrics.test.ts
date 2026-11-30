import { expect, it } from 'vitest'
import { parseLyricItems } from './lyrics.js'
import { analyzeM3N } from './analysis.js'
import { formatM3N } from '../m3n-format.js'

it.each(['café', 'cafe\u0301', 'l’été', "l'été", 'élè-ve', 'e\u0301-le\u0300-ve'])(
  'keeps Unicode Latin words and their syllable source ranges intact: %s', source => {
    const items = parseLyricItems(source, 7)
    expect(items.map(item => item.text)).toEqual(source.split('-'))
    for (const item of items) expect(source.slice(item.sourceStart - 7, item.sourceEnd - 7)).toBe(item.text)
    expect(items.map(item => item.wordpos)).toEqual(items.length > 1 ? items.map((_, index) => index === 0 ? 'i' : index === items.length - 1 ? 't' : 'm') : [undefined])
  })

it('keeps supplementary Chinese characters and combining marks in one alignment target each', () => {
  const source = '春𠮷木\u0301风'
  const items = parseLyricItems(source, 0)
  expect(items.map(item => item.text)).toEqual(['春', '𠮷', '木\u0301', '风'])
  expect(items.map(item => source.slice(item.sourceStart, item.sourceEnd))).toEqual(items.map(item => item.text))
})

it('preserves forced targets, punctuation, placeholders and grouped lyrics beside Unicode words', () => {
  expect(parseLyricItems('春+cafe\u0301', 0).map(item => [item.text, item.forceTiedTarget]))
    .toEqual([['春', false], ['cafe\u0301', true]])
  expect(parseLyricItems('café, {%2} (été) _', 0).map(item => [item.kind, item.text]))
    .toEqual([['text', 'café,'], ['placeholder', '%'], ['placeholder', '%'], ['text', 'été'], ['extender', '']])
})

it.each(['à é ö ü', 'a\u0300 e\u0301 o\u0308 u\u0308', '春 café l’été 风', 'Twin-kle twin-kle'])(
  'preserves lyric alignment and text through repeated formatting: %s', lyrics => {
    const source = `{4/4}\nN: 1 2 | 3 4 |||\nL: ${lyrics}`
    const analysis = analyzeM3N(source)
    expect(analysis.diagnostics).toEqual([])
    const formatted = formatM3N(source)
    const after = analyzeM3N(formatted)
    expect(after.diagnostics).toEqual([])
    const syllables = (value: typeof analysis) => value.score.lyrics.flatMap(block => block.syllables)
      .map(({ text, kind, forceTiedTarget, wordpos }) => ({ text, kind, forceTiedTarget, wordpos }))
    expect(syllables(after)).toEqual(syllables(analysis))
    expect(formatM3N(formatted)).toBe(formatted)
  })
