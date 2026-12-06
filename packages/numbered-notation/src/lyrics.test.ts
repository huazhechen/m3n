import { parseM3NDocument, validateM3NDiagnostics } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { lyricsByEvent } from './lyrics.js'

describe('lyrics across phrase boundaries', () => {
  it('leaves a tied continuation empty at a phrase opening in every verse', () => {
    const source = '{2/4}\nN: ||: 1^~ |\nL1: 春\nL2: 秋\nL3: 风\n---\nN: 1 2 | 3 4 :|||{x3}\nL1: 天花开\nL2: 天叶落\nL3: 吹云动'
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source)
    const lyrics = lyricsByEvent(document)
    const measures = document.parts.get('score')!.melody
    const text = (measure: number, event: number, row: number) => lyrics.get(measures[measure - 1]!.events[event]!)?.get(0)?.get(row)?.texts.join('')
    for (const row of [0, 1, 2]) {
      expect(text(2, 0, row)).toBe('')
      expect(text(2, 1, row)).toBe(['天', '天', '吹'][row])
      expect(text(3, 0, row)).toBe(['花', '叶', '云'][row])
    }
  })

  it('still allows an explicit lyric on a tied continuation at a phrase opening', () => {
    const document = parseM3NDocument('{4/4}\nN: 1^^~ |\nL: 春\n---\nN: 1^^ |||\nL: +风')
    const event = document.parts.get('score')!.melody[1]!.events[0]!
    expect(lyricsByEvent(document).get(event)?.get(0)?.get(0)?.texts).toEqual(['风'])
  })

  it.each([
    ['2~', '2', '2', '丙', '丁', ['', '丙'], ['', '丁']],
    ['2~', '2', '2', '丙', '+丁戊', ['', '丙'], ['丁', '戊']],
    ['2', '3', '5', '%丙', '%丁', ['', '丙'], ['', '丁']],
  ] as const)('aligns sibling endings for %s → %s / %s with lyrics %s / %s', (tail, first, second, l1, l2, firstText, secondText) => {
    const source = `{2/4}\nN: {lg}1 ${tail} |\nL: 甲乙\n---V1\nN: ${first}{/} 4 :||\nL: ${l1}\n---V2\nN: ${second}{/} 6 |||\nL: ${l2}`
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source)
    const lyrics = lyricsByEvent(document)
    const [, house1, house2] = document.parts.get('score')!.melody
    expect([house1, house2].map(house => house!.events.map(event =>
      [...lyrics.get(event)?.get(0)?.values() ?? []].flatMap(row => row.texts).join(''))))
      .toEqual([firstText, secondText])
  })
})

describe('shared lyric visit labels', () => {
  const rows = (source: string) => [...lyricsByEvent(parseM3NDocument(source)).values()]
    .flatMap(slots => [...slots.values()].flatMap(rows => [...rows.values()]))

  it('omits labels for one row shared by all three visits without losing playback passes', () => {
    const data = rows('{2/4}\nN: ||: 1 2 :|||{x3}\nL1: 春天\nL2: {L1}\nL3: {L1}')
    expect(data.map(row => row.texts.join('')).join('')).toBe('春天')
    expect(data.every(row => row.annotation === undefined)).toBe(true)
    expect(data.map(row => [...row.passes!])).toEqual([[1, 2, 3], [1, 2, 3]])
  })

  it('retains labels for different rows and partially shared visits', () => {
    const data = rows('{2/4}\nN: ||: 1 2 :|||{x3}\nL1: 春天\nL2: 花开\nL3: {L2}')
    expect(data.flatMap(row => row.annotation ? [row.annotation] : [])).toEqual(['1.', '2.3.'])
  })

  it('retains a label for a single row that only covers some actual visits', () => {
    const document = parseM3NDocument('{2/4}\nN: ||: 1 2 :|||{x3}\nL1: 春天\nL2: {L1}\nL3: {L1}')
    // A single shared block can also be restricted independently of the music.
    document.lyrics[0]!.sharedPasses = '2,3'
    const data = [...lyricsByEvent(document).values()].flatMap(slots => [...slots.values()].flatMap(rows => [...rows.values()]))
    expect(data.flatMap(row => row.annotation ? [row.annotation] : [])).toEqual(['2.3.'])
    expect(data.map(row => [...row.passes!])).toEqual([[2, 3], [2, 3]])
  })
})
