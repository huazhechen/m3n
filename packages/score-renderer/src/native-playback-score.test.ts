import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { BasicMIDI } from 'spessasynth_core'
import { describe, expect, it } from 'vitest'
import { buildMetronomeBeats, initialBeatDurationSeconds, initialBeatPadding } from './metronome.js'
import { NativePlaybackScore } from './native-playback-score.js'

const prepare = (source: string) => NativePlaybackScore.create(parseM3NDocument(source))

describe('native MIDI and playback index', () => {
  it.each([
    ['{4/4}{60qpm}\nN: ((1)) | 2 3 4 5 | 6^^ (7.) |||', 0.75],
    ['{2/4}{60qpm}\nN: (0) | 2 3 | 4 (5) |||', 0.5],
    ['{6/8}{60qpm}\nN: ((1)) | 2 3 4 | 5^ (6.) |||', 0.5],
    ['{4/4}{60qpm}\nN: 1 (2) | 3 4 5 6 | 7^ (1e) |||', 0.5],
    ['{4/4}{60qpm}\nN: 1 | 2 3 4 5 | 6^ 7 |||', 0],
    ['{4/4}{60qpm}\nN: 1 2 3 4 |||', 0],
  ])('aligns count-in padding with the MIDI beat unit: %s', async (source, padding) => {
    const score = await prepare(source)
    const midi = BasicMIDI.fromArrayBuffer(score.midi())
    expect(initialBeatPadding(midi)).toBe(padding)
    const firstBeat = buildMetronomeBeats(midi)[0]!.time
    const beatDuration = initialBeatDurationSeconds(midi)
    const firstBeatAfterCue = 3 + padding + firstBeat / beatDuration
    expect(firstBeatAfterCue).toBeCloseTo(Math.round(firstBeatAfterCue))
    score.destroy()
  })
  it('indexes tuplet subdivisions at MIDI boundaries through tempo changes and ties', async () => {
    const score = await prepare('{2/4}{120qpm}\nN: ([1 2 3:2]) {60qpm}([4~ 4 5:2]) |||')
    expect(score.elementsAtTime(166)[0]).toMatchObject({ tupletSlot: 0 })
    expect(score.elementsAtTime(167)[0]).toMatchObject({ tupletSlot: 1 })
    expect(score.elementsAtTime(334)[0]).toMatchObject({ tupletSlot: 2 })
    expect(score.elementsAtTime(500)[0]).toMatchObject({ tupletSlot: 0 })
    expect(score.elementsAtTime(834)[0]).toMatchObject({ tupletSlot: 1 })
    expect(score.elementsAtTime(1167)[0]).toMatchObject({ tupletSlot: 2 })
    expect(score.nextElementAtTime(100)).toMatchObject({ tupletSlot: 1 })
    expect(score.resumeTimeAt(100)).toBeCloseTo(1000 / 6)
    expect(score.resumeTimeAt(600)).toBeCloseTo(500 + 2000 / 3)
    expect(score.resumeTimeAt(900)).toBeCloseTo(500 + 2000 / 3)
    score.destroy()
  })
  it('resumes after interrupted notes and ties, keeps rests and restarts at the end', async () => {
    const score = await prepare('{4/4}{120qpm}\nN: 1 0 2 3 |||')
    expect(score.resumeTimeAt(250)).toBe(500)
    expect(score.resumeTimeAt(750)).toBe(750)
    expect(score.resumeTimeAt(1000)).toBe(1000)
    expect(score.resumeTimeAt(1250)).toBe(1500)
    expect(score.resumeTimeAt(1750)).toBe(0)
    const tied = await prepare('{4/4}{120qpm}\nN: 1~ 1 2 3 |||')
    expect(tied.resumeTimeAt(250)).toBe(1000)
    expect(tied.resumeTimeAt(750)).toBe(1000)
  })
  it('writes a standard format-1 MIDI with independent voices and all silent measures', async () => {
    const score = await prepare('{2/4}{120qpm}\nN: {rest=2} | 1 2 | {rest=2} |||\nB: {rest=2} | 1d^ | {rest=2} |||')
    const midi = BasicMIDI.fromArrayBuffer(score.midi())
    expect(midi.timeDivision).toBe(960)
    expect(midi.duration).toBeCloseTo(5)
    expect(midi.tracks.flatMap(track => track.events).filter(event => (event.statusByte & 240) === 144 && event.data[1]! > 0).map(event => [event.statusByte & 15, event.ticks / 960, event.data[0]])).toEqual([[0, 4, 60], [0, 5, 62], [1, 4, 48]])
    expect(buildMetronomeBeats(midi).filter(beat => beat.accent).map(beat => beat.time)).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('adds chord accompaniment only to an independent performance copy', async () => {
    const document = parseM3NDocument('{4/4}{C}\nN: 1 3 5 1 |||')
    const { prepareScoreSemantics } = await import('@m3n/notation')
    const semantics = prepareScoreSemantics(document)
    const plain = await NativePlaybackScore.create(document, semantics)
    const accompanied = await NativePlaybackScore.create(document, semantics, true)
    const independent = await NativePlaybackScore.create(document)
    const channels = BasicMIDI.fromArrayBuffer(accompanied.midi()).tracks.flatMap(track => track.events)
      .filter(event => (event.statusByte & 0xf0) === 0x90 && event.data[1]! > 0).map(event => event.statusByte & 15)
    expect(channels).toContain(2)
    expect(channels).toContain(3)
    expect(plain.midi()).toEqual(independent.midi())
    expect(semantics.performance?.notes.every(note => note.channel < 2 || note.channel === 9)).toBe(true)
    plain.destroy(); accompanied.destroy(); independent.destroy()
  })
  it('starts the metronome grid at the first full bar after an opening pickup', async () => {
    const document = parseM3NDocument('{4/4}{92qpm}\nN: (1) | 2 3 4 5 | 6^ 7 (1e) |||')
    const score = await NativePlaybackScore.create(document)
    const beats = buildMetronomeBeats(BasicMIDI.fromArrayBuffer(score.midi()))
    expect(beats.slice(0, 4).map(beat => beat.time)).toEqual([
      expect.closeTo(0.5 * 60 / 92), expect.closeTo(1.5 * 60 / 92),
      expect.closeTo(2.5 * 60 / 92), expect.closeTo(3.5 * 60 / 92),
    ])
    expect(beats[0]?.accent).toBe(true)
    score.destroy()
  })
  it('writes expressive note velocity and channel volume while preserving note-off messages', async () => {
    const score = await prepare('{4/4}\nN: {ppp}1{ac(7d)} {fff}2{tr} {cresc}3 4{/} |||\nB: 1d^^ |||')
    const midi = BasicMIDI.fromArrayBuffer(score.midi())
    const events = midi.tracks.flatMap(track => track.events)
    const notes = events.filter(event => (event.statusByte & 0xf0) === 0x90)
    const attacks = notes.filter(event => event.data[1]! > 0).map(event => event.data[1])
    expect(attacks).toContain(36)
    expect(attacks).toContain(124)
    expect(attacks).toContain(96)
    expect(notes.filter(event => event.data[1] === 0)).toHaveLength(notes.filter(event => event.data[1]! > 0).length)
    for (const channel of [0, 1]) {
      expect(events.some(event => event.ticks === 0 && event.statusByte === (0xb0 | channel) && event.data[0] === 7 && event.data[1] === 100)).toBe(true)
    }
    score.destroy()
  })
  it('encodes audible trill attacks while keeping one source highlight for the host note', async () => {
    const score = await prepare('{2/4}{120qpm}\nN: 3{tr} 4 |||')
    const midi = BasicMIDI.fromArrayBuffer(score.midi())
    const attacks = midi.tracks.flatMap(track => track.events).filter(event => (event.statusByte & 240) === 144 && event.data[1]! > 0)
    expect(attacks.map(event => event.data[0])).toEqual([64, 65, 64, 65, 64, 65, 64, 65, 64, 65])
    expect(new Set(attacks.map(event => event.ticks)).size).toBe(10)
    expect(midi.duration).toBeCloseTo(1)
    expect(score.elementsAtTime(0)).toEqual(score.elementsAtTime(499))
    expect(score.timeForElement('m3n-e-2')).toBe(500)
    expect(score.elementsAtTime(500)[0]!.xmlId).toBe('m3n-e-2')
    score.destroy()
  })
  it('uses MIDI-quantized tempo changes for source lookup and simultaneous highlighting', async () => {
    const score = await prepare('{2/4}{120qpm}\nN: 1 2 | {60qpm}3 4 |||\nB: 1d^ | 5d^ |||')
    expect(score.timeForElement('m3n-e-4')).toBe(1000)
    expect(score.elementsAtTime(1200).map(element => element.xmlId)).toEqual(['m3n-e-4', 'm3n-e-6'])
    expect(score.elementsAtTime(2000).map(element => element.xmlId)).toEqual(['m3n-e-6', 'm3n-e-5'])
    expect(score.elementsAtTime(-1)).toEqual([])
    expect(score.elementsAtTime(Infinity)).toEqual([])
    expect(score.elementsAtTime(3000)).toEqual([])
    expect(score.timeForElement('missing')).toBe(-1)
  })
  it('keeps a leading rest active at zero and distinguishes repeated order entries', async () => {
    const score = await prepare('{2/4}{120qpm}{order=A,B,A}\n===A\nN: ||: 0 1 :||\n===B\nN: 2 3 |||')
    const opening = score.elementsAtTime(0)
    expect(opening).toHaveLength(1)
    expect(opening[0]).toMatchObject({ orderIndex: 0 })
    expect(score.elementsAtTime(499)).toEqual(opening)
    expect(score.elementsAtTime(1000)[0]).toMatchObject({ xmlId: opening[0]!.xmlId, orderIndex: 0 })
    expect(score.elementsAtTime(2000)[0]).toMatchObject({ orderIndex: 1 })
    expect(score.elementsAtTime(3000)[0]).toMatchObject({ xmlId: opening[0]!.xmlId, orderIndex: 2 })
    score.destroy()
  })
  it('locates the next melody cue through rests, tempo changes and repeated occurrences', async () => {
    const score = await prepare('{2/4}{120qpm}{order=A,B,A}\n===A\nN: 0 1 ||\nB: (1d 2d) 3d |\n===B\nN: {60qpm}2 3 |||')
    expect(score.nextElementAtTime(0)).toEqual(score.elementsAtTime(0)[0])
    // A bass onset at 250 ms must not take the melody cue away from the next 1.
    expect(score.nextElementAtTime(100)).toEqual(score.elementsAtTime(500).find(element => element.xmlId === 'm3n-e-2'))
    expect(score.nextElementAtTime(501)).toEqual(score.elementsAtTime(1000).find(element => element.orderIndex === 1))
    expect(score.nextElementAtTime(2001)).toMatchObject({ orderIndex: 2, rendition: 2 })
    expect(score.nextElementAtTime(4000)).toBeUndefined()
    expect(score.nextElementAtTime(-1)).toBeUndefined()
    expect(score.nextElementAtTime(Infinity)).toBeUndefined()
    score.destroy()
    expect(() => score.nextElementAtTime(0)).toThrow('释放')
  })
  it('returns independent MIDI buffers and rejects operations after disposal', async () => {
    const score = await prepare('{2/4}\nN: 1 2 |||')
    const first = score.midi(), second = score.midi()
    expect(first).not.toBe(second)
    expect(first).toEqual(second)
    new Uint8Array(first).fill(0)
    expect(new Uint8Array(score.midi())[0]).toBe(77)
    score.destroy(); score.destroy()
    expect(() => score.midi()).toThrow('释放')
    expect(() => score.elementsAtTime(0)).toThrow('释放')
  })
  it('keeps ties through a third repeat pass without reattacking continuations', () => {
    const document = parseM3NDocument('{2/4}\nN: ||: 1~ 1 :|||{x3}')
    const performance = compileScorePerformance(document)
    expect(performance.notes.map(note => [note.start, note.end])).toEqual([[0, 2], [2, 4], [4, 6]])
    expect(performance.elements.some(element => element.start === 5 && element.rendition === 3)).toBe(true)
  })
  it('sustains a twelve-beat tied chain while retaining each source highlight', () => {
    const performance = compileScorePerformance(parseM3NDocument('{4/4}\nN: 1^^~ | 1^^~ | 1^^ |||'))
    expect(performance.notes).toHaveLength(1)
    expect(performance.notes[0]).toMatchObject({ start: 0, end: 12 })
    expect(performance.elements.map(element => [element.start, element.end])).toEqual([[0, 4], [4, 8], [8, 12]])
  })
  it.each([
    '{2/4}\nN: ||: [123:2] :|||',
    '{2/4}\nN: 1~ 1 | {60qpm}2 3 |||\nB: 1d^ | 5d^ |',
    '{2/4}\nN: {segno}1 2{tocoda} |\n---\nN: 3 4{ds} ||\n---\nN: {coda}5 6 |||',
  ])('independently decodes generated MIDI for every performed event: %s', async source => {
    const document = parseM3NDocument(source)
    const performance = compileScorePerformance(document)
    const score = await NativePlaybackScore.create(document)
    const midi = BasicMIDI.fromArrayBuffer(score.midi())
    const decoded = midi.tracks.flatMap(track => track.events.filter(event => (event.statusByte & 240) === 144 && event.data[1]! > 0).map(event => ({ pitch: event.data[0], tick: event.ticks, channel: event.statusByte & 15 }))).sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.pitch! - b.pitch!)
    expect(decoded).toEqual(performance.notes.map(note => ({ pitch: note.pitch, tick: Math.round(note.start * 960), channel: note.channel })).sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.pitch - b.pitch))
    expect(midi.duration).toBeGreaterThan(0)
    expect(performance.elements.length).toBeGreaterThanOrEqual([...document.parts.values()].flatMap(part => part.melody.flatMap(measure => measure.events)).length)
    score.destroy()
  })
})

it('reuses prepared performance while keeping each playback instance independently disposable', async () => {
  const { prepareScoreSemantics } = await import('@m3n/notation')
  const document = parseM3NDocument('{2/4}{120qpm}\nN: [1 3 5:h]{arp} 2{tr} | 3~ 3 :|||')
  const semantics = prepareScoreSemantics(document)
  const expected = compileScorePerformance(document, semantics)
  const first = await NativePlaybackScore.create(document, semantics)
  const second = await NativePlaybackScore.create(document, semantics)
  const independent = await NativePlaybackScore.create(document)
  expect(semantics.performance).toBe(expected)
  expect(first.midi()).toEqual(independent.midi())
  first.destroy()
  expect(second.elementsAtTime(100)).toEqual(independent.elementsAtTime(100))
  expect(second.resumeTimeAt(1250)).toBe(independent.resumeTimeAt(1250))
  second.destroy(); independent.destroy()
})
