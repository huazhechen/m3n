import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from './m3n-direct.js'
import { DEFAULT_PLAYBACK_VELOCITY } from './performance-dynamics.js'
import { compileScorePerformance } from './performance.js'

const compile = (source: string) => compileScorePerformance(parseM3NDocument(source))
const pitches = (source: string) => compile(source).notes.map(note => note.pitch)

describe('native performance compiler', () => {
  it('uses a louder default velocity for melody, bass, grace notes and trills', () => {
    const result = compile('{4/4}\nN: 1{ac(7d)} 2{tr} 3 4 |||\nB: 1d^^ |||')
    expect(result.notes.some(note => note.channel === 1)).toBe(true)
    expect(result.notes.some(note => note.end - note.start < 0.1)).toBe(true)
    expect(result.notes.every(note => note.velocity === DEFAULT_PLAYBACK_VELOCITY)).toBe(true)
    expect(result.beats).toBe(4)
  })
  it('compiles absolute pitches with measure accidentals, key changes and octave shifts', () => {
    expect(pitches('{key=G}{4/4}\nN: 7 4# 4 4= | 4 {key=F}1 {8va}[135:h]{/} 0 |||')).toEqual([78, 73, 73, 72, 72, 65, 77, 81, 84])
  })
  it('gives melody and bass independent clocks and MIDI channels', () => {
    const result = compile('{2/4}\nN: 1 2 | 3 4 |||\nB: 1d^ | 5d^ |||')
    expect(result.notes.filter(note => note.channel === 0).map(note => note.start)).toEqual([0, 1, 2, 3])
    expect(result.notes.filter(note => note.channel === 1).map(note => [note.pitch, note.start, note.end])).toEqual([[48, 0, 2], [55, 2, 4]])
    expect(result.beats).toBe(4)
  })
  it('preserves long and dotted durations from the semantic document', () => {
    const result = compile('{4/4}\nN: 1^^^ | 2.. ((3)) 0^ |||')
    expect(result.notes.map(note => [note.start, note.end])).toEqual([[0, 8], [8, 9.75], [9.75, 10]])
    expect(result.beats).toBe(12)
  })
  it('merges a complete tied chain while preserving every source event', () => {
    const result = compile('{4/4}\nN: 1~ 1~ 1~ 1 |||')
    expect(result.notes.map(note => [note.start, note.end, note.pitch])).toEqual([[0, 4, 60]])
    expect(result.elements.map(element => [element.xmlId, element.start])).toEqual([['m3n-e-1', 0], ['m3n-e-2', 1], ['m3n-e-3', 2], ['m3n-e-4', 3]])
  })
  it('ties chords by absolute pitch and tuplets through their endpoint notes', () => {
    expect(compile('{4/4}\nN: [135:h]^~ [135:h]^ |||').notes.map(note => [note.pitch, note.end])).toEqual([[60, 4], [64, 4], [67, 4]])
    const notes = compile('{4/4}\nN: 1~ [123~:2] 3 |||').notes
    expect(notes.map(note => note.pitch)).toEqual([60, 62, 64])
    for (const [index, expected] of [[0, 5 / 3], [5 / 3, 7 / 3], [7 / 3, 4]].entries()) {
      expect(notes[index]!.start).toBeCloseTo(expected[0]!)
      expect(notes[index]!.end).toBeCloseTo(expected[1]!)
    }
  })
  it('sustains internal tuplet ties through incoming and outgoing ties without extra attacks', () => {
    const result = compile('{4/4}\nN: 1~ ([1~ 1 1~:2]) ([1~ 1~ 1~:2]) 1 |||')
    expect(result.notes).toHaveLength(2)
    for (const [index, [start, end]] of [[0, 5 / 3], [5 / 3, 4]].entries()) {
      expect(result.notes[index]!.pitch).toBe(60)
      expect(result.notes[index]!.start).toBeCloseTo(start!)
      expect(result.notes[index]!.end).toBeCloseTo(end!)
    }
    expect(result.elements).toHaveLength(8)
    expect(result.elements.map(element => element.tupletSlot)).toEqual([undefined, 0, 1, 2, 0, 1, 2, undefined])
  })
  it('keeps a tied continuation sounding through its on-beat grace', () => {
    const result = compile('{2/4}\nN: 6e~ 6e{ac(5e)} |||')
    expect(result.notes.map(note => [note.pitch, note.start, note.end])).toEqual([[81, 0, 2], [79, 1, 1.0625]])
  })
  it('does not tie across a navigation jump to an unrelated equal pitch', () => {
    const result = compile('{2/4}\nN: 1 2 | {segno}3 4 | 4^~ {ds} |||')
    expect(result.notes.filter(note => note.pitch === 65).map(note => note.start)).toEqual([3, 4, 7, 8])
  })
  it('expands tuplets including rests with exact domain durations', () => {
    const result = compile('{2/4}\nN: [102:2] |||')
    expect(result.beats).toBe(2)
    expect(result.elements.map(element => [element.start, element.end, element.tupletSlot])).toEqual([[0, 2 / 3, 0], [2 / 3, 4 / 3, 1], [4 / 3, 2, 2]])
    expect(result.notes.map(note => [note.pitch, note.start, note.end])).toEqual([[60, 0, 2 / 3], [62, 4 / 3, 2]])
  })
  it('restores the written tempo and meter when revisiting a section', () => {
    const result = compile('{3/4}{120qpm}{order=A,B,A}\n===A\nN: 1 2 3 ||\n===B\nN: {2/4}{60qpm}4 5 |||')
    expect(result.tempos).toEqual([{ beat: 0, qpm: 120 }, { beat: 3, qpm: 60 }, { beat: 5, qpm: 120 }])
    expect(result.meters).toEqual([{ beat: 0, count: 3, unit: 4 }, { beat: 3, count: 2, unit: 4 }, { beat: 5, count: 3, unit: 4 }])
    expect(result.elements.filter(element => element.xmlId === 'm3n-e-1').map(element => element.rendition)).toEqual([1, 2])
  })
  it('preserves silence before and after audible notes', () => {
    const result = compile('{3/4}\nN: {rest=2} | 1 0^ | {rest=3} |||')
    expect(result.notes.map(note => note.start)).toEqual([6])
    expect(result.beats).toBe(18)
  })
  it('steals bounded on-beat durations for grace groups and spreads arpeggios', () => {
    const result = compile('{4/4}\nN: 1{ac(7d)} 2{ap(3)} [135:h]{arp} 0 |||')
    expect(result.notes.map(note => [note.pitch, note.start])).toEqual([[59, 0], [60, 0.0625], [64, 1], [62, 1.5], [60, 2], [64, 2.0625], [67, 2.125]])
    expect(result.notes.every(note => note.end > note.start)).toBe(true)
  })
  it('alternates trills with the diatonic upper neighbor without moving source timing', () => {
    const result = compile('{4/4}\nN: 1{tr} 3{tr} 7{tr} 1e |||')
    for (const [beat, principal, upper] of [[0, 60, 62], [1, 64, 65], [2, 71, 72]]) {
      const notes = result.notes.filter(note => note.start >= beat! && note.start < beat! + 1)
      expect(notes.map(note => note.pitch)).toEqual([principal, upper, principal, upper, principal, upper, principal, upper, principal])
      expect(notes[0]!.start).toBe(beat)
      expect(notes.at(-1)!.end).toBe(beat! + 1)
      notes.slice(1).forEach((note, index) => expect(note.start).toBe(notes[index]!.end))
    }
    expect(result.elements.map(element => [element.start, element.end])).toEqual([[0, 1], [1, 2], [2, 3], [3, 4]])
    expect(result.beats).toBe(4)
  })
  it.each([
    ['{key=G}\nN: 7{tr}', 78, 79],
    ['{key=F}\nN: 3{tr}', 69, 70],
    ['{key=Am}\nN: 7{tr}', 71, 72],
    ['N: 2# 1{tr}', 60, 63],
    ['N: 2# | 1{tr}', 60, 62],
    ['N: 2# {key=G}5{tr}', 74, 76],
    ['N: 1#{tr}', 61, 62],
    ['N: {8va}7d{tr}{/}', 71, 72],
    ['N: 7dd{tr}', 47, 48],
  ])('resolves trill auxiliaries in %s', (source, principal, upper) => {
    const notes = compile(source).notes.slice(-9)
    expect(notes.map(note => note.pitch)).toEqual([principal, upper, principal, upper, principal, upper, principal, upper, principal])
  })
  it('trills chord tones and bass independently, following on-beat graces and arpeggios', () => {
    const result = compile('{2/4}\nN: [135:h]{tr}{arp}{ac(7d)} 0 |||\nB: 7d{tr} 0 |||')
    expect(result.notes[0]).toMatchObject({ pitch: 59, channel: 0, start: 0, end: 1 / 16 })
    for (const [pitch, start] of [[60, 1 / 16], [64, 2 / 16], [67, 3 / 16]]) {
      const notes = result.notes.filter(note => note.channel === 0 && note.pitch === pitch)
      expect(notes[0]!.start).toBe(start)
      expect(notes.at(-1)!.end).toBe(1)
    }
    expect(result.notes.filter(note => note.channel === 1).map(note => note.pitch)).toEqual([59, 60, 59, 60, 59, 60, 59, 60, 59])
    expect(result.notes.every(note => note.end > note.start && note.end <= 1)).toBe(true)
  })
  it('continues a trill through ties and starts a later trill at its own written onset', () => {
    const sustained = compile('{3/4}\nN: 1~{tr} 1~ 1 |||')
    expect(sustained.notes).toHaveLength(25)
    expect(sustained.notes.at(-1)).toMatchObject({ pitch: 60, end: 3 })
    const later = compile('{3/4}\nN: 1~ 1~{tr} 1 |||')
    expect(later.notes[0]).toMatchObject({ pitch: 60, start: 0, end: 1 })
    expect(later.notes[1]).toMatchObject({ pitch: 60, start: 1 })
    expect(later.notes.at(-1)!.end).toBe(3)
  })
  it('bounds short and dotted trills and expands every repeat', () => {
    const result = compile('{2/4}\nN: ||: (((1{tr}))) 2... :||')
    expect(result.beats).toBe(4)
    expect(result.notes).toHaveLength(8)
    expect(result.notes.slice(0, 3).map(note => note.pitch)).toEqual([60, 62, 60])
    expect(result.notes[2]!.end).toBe(0.125)
    expect(result.notes[6]!.end).toBe(2.125)
  })
  it('plays one upper turn for pralls and sustains the remaining duration', () => {
    const result = compile('{4/4}\nN: 1{prall} 3^.{prall} |||')
    expect(result.notes.map(note => [note.pitch, note.start, note.end])).toEqual([
      [60, 0, .125], [62, .125, .25], [60, .25, 1],
      [64, 1, 1.125], [65, 1.125, 1.25], [64, 1.25, 4],
    ])
    expect(result.elements.map(element => [element.start, element.end])).toEqual([[0, 1], [1, 4]])
    expect(result.beats).toBe(4)
  })
  it.each([
    ['{key=F}\nN: 3{prall}', 69, 70],
    ['N: 2# 1{prall}', 60, 63],
    ['N: 2# | 1{prall}', 60, 62],
    ['N: {8va}7d{prall}{/}', 71, 72],
  ])('resolves prall auxiliaries in %s', (source, principal, upper) => {
    expect(compile(source).notes.slice(-3).map(note => note.pitch)).toEqual([principal, upper, principal])
  })
  it('bounds short pralls and plays them on each repeat', () => {
    const result = compile('{2/4}\nN: ||: (((1{prall}))) 2... :||')
    expect(result.notes).toHaveLength(8)
    expect(result.notes.slice(0, 3).map(note => note.pitch)).toEqual([60, 62, 60])
    expect(result.notes[2]!.end).toBe(.125)
    expect(result.notes[6]!.end).toBe(2.125)
    expect(result.notes.every(note => note.end > note.start)).toBe(true)
    expect(result.beats).toBe(4)
  })
  it('plays pralls at their written tie onsets and holds through unmarked ties', () => {
    const result = compile('{4/4}\nN: 1~ 1~{prall} 1~ 1{prall} |||')
    expect(result.notes.map(note => [note.pitch, note.start, note.end])).toEqual([
      [60, 0, 1], [60, 1, 1.125], [62, 1.125, 1.25], [60, 1.25, 3],
      [60, 3, 3.125], [62, 3.125, 3.25], [60, 3.25, 4],
    ])
  })
  it('plays pralls on chord tones and bass after grace notes and arpeggios', () => {
    const result = compile('{2/4}\nN: [135:h]{prall}{arp}{ac(7d)} 0 |||\nB: 7d{prall} 0 |||')
    expect(result.notes[0]).toMatchObject({ pitch: 59, channel: 0, start: 0, end: 1 / 16 })
    for (const [pitch, upper, start] of [[60, 62, 1 / 16], [64, 65, 2 / 16], [67, 69, 3 / 16]]) {
      const notes = result.notes.filter(note => note.channel === 0 && note.start! >= start! && note.start! <= start! + .25)
      expect(notes).toContainEqual(expect.objectContaining({ pitch, start }))
      expect(notes).toContainEqual(expect.objectContaining({ pitch: upper, start: start! + .125 }))
      expect(result.notes).toContainEqual(expect.objectContaining({ pitch, start: start! + .25, end: 1 }))
    }
    expect(result.notes.filter(note => note.channel === 1).map(note => note.pitch)).toEqual([59, 60, 59])
    expect(result.notes.every(note => note.end > note.start && note.velocity === DEFAULT_PLAYBACK_VELOCITY)).toBe(true)
  })
  it('does not read or mutate source text and is deterministic', () => {
    const document = parseM3NDocument('{2/4}\nN: ||: 1 2 :||')
    const original = structuredClone(document)
    Object.defineProperty(document, 'source', { get() { throw new Error('source must not be scanned') } })
    // unfoldScorePerformance spreads metadata; it must not access source either.
    expect(() => compileScorePerformance(document)).not.toThrow()
    expect(compileScorePerformance(original)).toEqual(compileScorePerformance(original))
  })
})
