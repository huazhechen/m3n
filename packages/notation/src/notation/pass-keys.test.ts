import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '../m3n-direct.js'
import { formatM3N } from '../m3n-format.js'
import { validateM3NDiagnostics } from '../m3n-validate.js'
import { compileScorePerformance } from '../performance.js'
import { incomingMeasureKeys } from './key-connections.js'
import { unfoldScorePerformance } from './performance-order.js'

const pitches = (source: string) => compileScorePerformance(parseM3NDocument(source)).notes.map(note => note.pitch)

describe('numbered keys in ordinary repeats', () => {
  it('uses the pass key for melody, chords, grace notes and inherited bass, then resets at a plain key', () => {
    const source = '{key=Eb}{2/4}\nN: ||: {key=Eb,F}[1 3 5:h] 2{ac(1)} | 3 4 :||\n---\nN: {key=G}1 2 |||\nB: 1d^ | 5d^ | 1d^ |'
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source), before = structuredClone(document)
    const performance = compileScorePerformance(document)
    expect(performance.notes.filter(note => note.channel === 0).map(note => note.pitch)).toEqual([63,67,70,63,65,67,68,65,69,72,65,67,69,70,67,69])
    expect(performance.notes.filter(note => note.channel === 1).map(note => note.pitch)).toEqual([51,58,53,60,55])
    expect(pitches(formatM3N(source))).toEqual(pitches(source))
    expect(document).toEqual(before)
    const bars = document.parts.get('score')!.melody
    expect([...incomingMeasureKeys(document,bars).get(bars[0]!)!]).toEqual(['Eb'])
    expect(unfoldScorePerformance(document).parts.get('score')!.melody.flatMap(bar => bar.events).every(event => !event.keyPasses)).toBe(true)
  })

  it('starts a repeat at a local first house after a pickup and selects the second-house key', () => {
    const source = '{key=Eb}{2/4}\nN: 0 5d |\n---V1\nN: ||: {key=Eb,F}1 2 |\n---V2\nN: 3 4 |\n---\nN: 5 6 |\n---V1\nN: {key=E}1 2 :||\n---V2\nN: {key=F}1 0 |||'
    expect(validateM3NDiagnostics(source)).toEqual([])
    expect(pitches(source)).toEqual([58,63,65,70,72,64,66,69,70,72,74,65])
    const document = parseM3NDocument(source), bars = document.parts.get('score')!.melody
    expect([...incomingMeasureKeys(document,bars).get(bars[3]!)!]).toEqual(['Eb','F'])
  })

  it('supports header key lists and multi-rests, and stops inheriting the list after an ordinary key', () => {
    const source = '{key=C,D}{2/4}\nN: ||: {rest=2} | 1 2 :||\n---\nN: {key=G}1 2 |||'
    expect(validateM3NDiagnostics(source)).toEqual([])
    expect(pitches(source)).toEqual([60,62,62,64,67,69])
    expect(parseM3NDocument(source).key).toBe('C')
  })

  it('anchors a D.S. return above B while keeping the numbered keys independent of register', () => {
    const source = `{key=B}{2/4}
N: ||: 1 2 |
B: 1d^ |
---
N: {segno}{key=B,B,D5}3{ac(2)} [1 3 5:h]{tocoda} |
B: 1d^ |
---
N: {key=B}6 7{ds} :||
B: 1d^ |
---
N: {coda}{key=D}1e 2e |||
B: 1d^ |`
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source), before = structuredClone(document)
    const performance = compileScorePerformance(document)
    const visits = [2, 8, 12].map(start => performance.notes.filter(note => note.start >= start && note.start < start + 2)
      .map(note => [note.pitch, note.start - start, note.end - start, note.channel]))
    expect(visits[1]).toEqual(visits[0])
    expect(visits[2]).toEqual(visits[0]!.map(([pitch, ...rest]) => [pitch! + 3, ...rest]))
    const keyed = document.parts.get('score')!.melody[1]!.events[0]!
    expect(keyed.keyPasses).toEqual(['B', 'B', 'D'])
    expect(keyed.keyPassOctaves).toEqual([4, 4, 5])
    expect(pitches(formatM3N(source))).toEqual(pitches(source))
    expect(document).toEqual(before)
    expect(unfoldScorePerformance(document).parts.get('score')!.melody.flatMap(bar => bar.events)
      .every(event => !event.keyPasses && !event.keyPassOctaves)).toBe(true)
  })

  it('inherits header register anchors into rests and bass, and resets them at a plain key', () => {
    const source = '{key=B,D5}{2/4}\nN: ||: {rest=1} | 1 2 :||\nB: {rest=1} | 1d^ |\n---\nN: {key=D}1 2 |||\nB: 1d^ |'
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source)
    expect(document.key).toBe('B')
    expect(document.parts.get('score')!.melody[0]!.multiRestState?.keyPassOctaves).toEqual([4, 5])
    expect(compileScorePerformance(document).notes.filter(note => note.channel === 0).map(note => note.pitch))
      .toEqual([71, 73, 74, 76, 62, 64])
    expect(compileScorePerformance(document).notes.filter(note => note.channel === 1).map(note => note.pitch))
      .toEqual([59, 62, 50])
    expect(pitches(formatM3N(source))).toEqual(pitches(source))
  })

  it.each([
    ['{2/4}\nN: ||: {key=B,D9}1 2 :|||', '调号格式非法'],
    ['{key=D5}{2/4}\nN: 1 2 |||', '调号格式非法'],
    ['{2/4}\nN: ||: {key=Eb,F,}1 2 :|||', '调号格式非法'],
    ['{2/4}\nN: ||: 1 {key=Eb,F}2 :|||', '分遍调号必须写在小节开头'],
    ['{2/4}\nN: ||: {key=Eb,F}1 2 :|||{x3}', '缺少第 3 遍'],
    ['{2/4}{order=A,A}\n===A\nN: {key=Eb,F}1 2 |||', '不能与显式 order 混用'],
  ])('rejects unusable pass keys: %s', (source, message) => {
    expect(validateM3NDiagnostics(source).some(item => item.message.includes(message))).toBe(true)
  })
})
