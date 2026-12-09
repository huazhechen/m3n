import { parseM3NDocument, validateM3NDiagnostics } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { describeAccessibleScore } from './score-accessibility'

function read(source: string, options: Parameters<typeof describeAccessibleScore>[1] = {}) {
  expect(validateM3NDiagnostics(source)).toEqual([])
  return describeAccessibleScore(parseM3NDocument(source), options)
}
const all = (score: ReturnType<typeof read>) => score.measures.flatMap(m => m.voices.flatMap(v => v.events)).join('\n')

describe('front-end accessible score descriptions', () => {
  it('explains pitch notation once and announces unchanged settings only at their first occurrence', () => {
    const text = read('{key=C}{2/4}{60qpm}\nN: 1 2 | 3 4 | {key=G}{90qpm}5 6 |||')
    expect(text.summary).toContain('科学音高记法')
    expect(all(text)).not.toContain('科学音高记法')
    expect(text.measures[0]!.voices[0]!.events[0]).toContain('每分钟60拍')
    expect(text.measures[1]!.voices[0]!.events[0]).not.toMatch(/调性|为一小节|每分钟/)
    expect(text.measures[2]!.voices[0]!.events[0]).toContain('调性G大调')
    expect(text.measures[2]!.voices[0]!.events[0]).toContain('每分钟90拍')
  })
  it('matches compact first-visit keys and expanded absolute displays without changing event identity', () => {
    const source = '{key=C}{2/4}{order=A@Db,A}\n===A\nN: 1 2 |||\nB: 1d 2d |\nL1: 春天\nL2: 秋天'
    const compact = read(source, { notationMode: 'movable', forDisplay: true })
    expect(compact.measures).toHaveLength(1)
    expect(compact.measures[0]!.voices[0]!.eventIds).toEqual(['m3n-e-1', 'm3n-e-2'])
    expect(all(compact)).toContain('音高升C4')
    expect(compact.measures[0]!.voices[1]!.events[0]).toContain('音高升C3')
    expect(all(compact)).toContain('歌词“春”')
    const staff = read(source, { notationMode: 'staff', forDisplay: true })
    expect(staff.measures).toHaveLength(2)
    expect(staff.measures[1]!.voices[0]!.eventIds[0]).toMatch(/-rend2$/)
    expect(staff.measures[1]!.voices[0]!.events[0]).toContain('；C4；')
    expect(staff.measures[1]!.voices[0]!.events[0]).toContain('歌词“秋”')
  })
  it('announces pickup subdivisions and the entire following second beat', () => {
    const source = '{2/4}\nN: ((7 6 5# 6)) | (1 0) ((2 1 7 1)) | (3 0) ((4 3 2# 3)) | 1 |||'
    const text = read(source)
    expect(text.measures[0]!.label).toContain('弱起，共1拍')
    expect(text.measures[0]!.voices[0]!.events.map(event => event.split('；')[0])).toEqual(['第2拍', '第2.25拍', '第2.5拍', '第2.75拍'])
    expect(text.measures[0]!.voices[0]!.compact).toBe('7 6 升5 6')
    expect(text.measures[1]!.voices[0]!.events.map(event => event.split('；')[0])).toEqual(['第1拍', '第1.5拍', '第2拍', '第2.25拍', '第2.5拍', '第2.75拍'])
    expect(text.measures[1]!.voices[0]!.compact).toBe('1 0 2 1 7 1')
    expect(text.measures[2]!.voices[0]!.compact).toBe('3 0 4 3 升2 3')
  })
  it('simplifies rhythm and octaves while retaining carried accidentals, rests and chords', () => {
    const text = read('{4/4}\nN: (2#e 2e 2=e 2e) [135:h] 0 |||')
    expect(text.measures[0]!.voices[0]!.compact).toBe('升2 升2 2 2 （1、3、5） 0')
    expect(read('{2/4}\nN: 2## 3bb |||').measures[0]!.voices[0]!.compact).toBe('升升2 降降3')
  })
  it('describes pitches, octave, duration, rests, lyrics and tied continuations', () => {
    const text = read('{title="试唱"}{key=C}{4/4}\nN: 1e (2#d 0) 3~ 3 |||\nL: 春夏天')
    expect(text.title).toBe('试唱，无障碍读谱')
    expect(all(text)).toContain('哆，音级1，音高C5')
    expect(all(text)).toContain('升来，音级2，音高降E3')
    expect(all(text)).toContain('八分休止符，0.5拍')
    expect(all(text)).toContain('延续前一个同音，不重新发音')
    expect(all(text)).toContain('歌词“春”')
  })
  it('updates absolute pitch and key with transposition and keeps movable degrees', () => {
    const score = parseM3NDocument('{key=Bb}{2/4}{60qpm}\nN: 1 2 |||'), before = structuredClone(score)
    const text = describeAccessibleScore(score, { transpose: 3, tempoScale: 2 })
    expect(text.summary).toContain('降D大调')
    expect(text.summary).toContain('每分钟120拍')
    expect(all(text)).toContain('哆，音级1，音高升C5')
    expect(score).toEqual(before)
  })
  it('uses staff pitch without changing the semantic score', () => {
    expect(all(read('{key=D}{2/4}\nN: 1 2 |||', { notationMode: 'staff' }))).not.toContain('音级')
  })
  it('reads compound-meter beat units, dotted notes and bass separately', () => {
    const text = read('{6/8}\nN: 1. 2. |||\nB: 1d. 2d. |')
    expect(text.summary).toContain('以8分音符为一拍')
    expect(text.measures[0]!.voices.map(v => v.name)).toEqual(['旋律', '低音'])
    expect(all(text)).toContain('附点四分音符，3拍')
    expect(all(text)).toContain('第4拍')
  })
  it('retains every verse and states actual ending modulation', () => {
    const text = read('{key=C}{2/4}\nN: ||: 1 2 |\nL1: 春天\nL2: 秋天\n---V1\nN: {key=G}3 4 :||\n---V2\nN: {key=G}5 6 |||')
    expect(all(text)).toContain('第1遍歌词“春”')
    expect(all(text)).toContain('第2遍歌词“秋”')
    expect(text.measures[2]!.label).toContain('第2遍房子')
    expect(text.measures[2]!.label).toContain('转调至G大调')
    expect(text.measures[1]!.label).toContain('反复结束，共演奏2遍')
  })
  it('describes the To Coda exit and coda entry', () => {
    const score = read('{2/4}\nN: ||: 1 2{tocoda} |\n---\nN: 3 4 :||\n---\nN: {coda}5 6 |||')
    expect(score.measures[0]!.label).toContain('返回后跳至尾声')
    expect(score.measures[2]!.label).toContain('尾声起点')
  })
  it('associates tuplet lyrics with each sounded slot and describes chords', () => {
    const text = read('{4/4}\nN: [1 0 3:2] [135:h]^ |||\nL: 春天好')
    expect(all(text)).toContain('3连音，总时值2拍')
    expect(all(text)).toMatch(/第1音：.*歌词“春”/)
    expect(all(text)).toMatch(/第3音：.*歌词“天”/)
    expect(all(text)).toContain('和音，同时奏出')
  })
  it('reads rests and navigation and preserves measure numbers after a multi-rest', () => {
    const text = read('{2/4}\nN: {segno}{rest=3} | 1 2{fine} |\n---\nN: 3 4{ds} |||')
    expect(text.measures[0]!.voices[0]!.events[0]).toContain('连续休止3小节')
    expect(text.measures[1]!.label).toContain('第4小节')
    expect(text.measures[2]!.label).toContain('返回标记处重奏')
  })
  it('expands keyed visits with correct pitches and corresponding lyrics', () => {
    const text = read('{key=C}{2/4}{order=A,A@Db5}\n===A\nN: 1 2 |||\nL1: 春天\nL2: 秋天')
    expect(text.summary).toContain('换调再现按演奏顺序展开阅读')
    expect(text.measures).toHaveLength(2)
    expect(text.measures[1]!.voices[0]!.events[0]).toContain('升C5')
    expect(text.measures[1]!.voices[0]!.events[0]).toContain('歌词“秋”')
    expect(text.measures[1]!.voices[0]!.events[0]).not.toContain('歌词“春”')
  })
})

it('announces an unmeasured interlude without adding a numbered bar', () => {
  const text = read('{4/4}\nN: 1 2 3 4 | {interlude} | 5 6 7 1e |||')
  expect(text.measures).toHaveLength(3)
  expect(text.measures[0]!.label).toContain('第1小节')
  expect(text.measures[1]!.label).toContain('间奏（小节数不定，播放跳过）')
  expect(all(text)).toContain('间奏，小节数不定，播放跳过')
  expect(text.measures[2]!.label).toContain('第2小节')
})

it('announces unpitched X attacks and lyrics without inventing a pitch', () => {
  for (const notationMode of ['movable', 'fixed', 'staff'] as const) {
    const text = read('{key=F#}{4/4}\nN: X. (X) X^ |||\nL: 甲乙丙', { notationMode, transpose: 5 })
    expect(text.measures[0]!.voices[0]!.compact).toBe('X X X')
    const events = all(text)
    expect(events.match(/无固定音高/g)).toHaveLength(3)
    expect(events).toContain('歌词“甲”')
    expect(events).not.toMatch(/音级|音高[A-G]|undefined|NaN/)
  }
})


it('reads fixed C digits with sharps and unfolded visit lyrics after transposition', () => {
  const fixed = read('{key=C}{2/4}{order=A@Eb,A@Ab5}\n===A\nN: 1 2 |||\nL1: 春天\nL2: 秋天', { notationMode: 'fixed', transpose: 1, forDisplay: true })
  expect(fixed.fixedDo).toBe(true)
  expect(fixed.measures.map(measure => measure.voices[0]!.compact)).toEqual(['3 升4', '（转调至A大调） 6 7'])
  expect(all(fixed)).toContain('固定唱名咪')
  expect(all(fixed)).toContain('歌词“秋”')
  const chromatic = read('{key=Eb}{4/4}\nN: 1 2 4 5 |||', { notationMode: 'fixed' })
  expect(chromatic.measures[0]!.voices[0]!.compact).toBe('升2 4 升5 升6')
})
