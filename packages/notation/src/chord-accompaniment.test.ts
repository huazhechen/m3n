import { describe, expect, it } from 'vitest'
import { compileChordAccompaniment } from './chord-accompaniment.js'
import { parseM3NDocument } from './m3n-direct.js'

const accompaniment = (source: string) => compileChordAccompaniment(parseM3NDocument(source))

describe('chord accompaniment', () => {
  it('produces a restrained low pulse and chordal response for a synthetic melody', () => {
    const notes = accompaniment('{key=C}{4/4}{120qpm}\nN: 1 3 5 1 | 5 4 3 2 |||')
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.every(note => note.pitch >= 36 && note.pitch <= 65)).toBe(true)
    expect(notes.every(note => note.channel === 2 || note.channel === 3)).toBe(true)
    expect(notes.some(note => note.start === 0 && note.channel === 2)).toBe(true)
  })

  it('honors explicit chord symbols and N.C.', () => {
    const notes = accompaniment('{key=C}{4/4}{120qpm}\nN: 1 3 5 1 | 1 3 5 1 |||\nC: G | N.C. |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 7)).toBe(true)
    expect(notes.some(note => note.start >= 4)).toBe(false)
  })

  it('changes explicit chords at their written onset within a measure', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1 1 5 5 |||\nC: (I) (IV) |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 0)).toBe(true)
    expect(notes.some(note => note.start === 2 && note.pitch % 12 === 5)).toBe(true)
  })

  it('keeps thirds on the downbeat and follows clear major and minor triads', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1 3 5 3 | 6 1 3 6 | 4 6 1 4 | 5 7 2 5 |||')
    expect([0, 4, 8, 12].map(start => notes.filter(n => n.start === start).map(n => n.pitch % 12)))
      .toEqual([[0, 4], [9, 0], [5, 9], [7, 11]])
    expect(notes.some(n => n.start === .5)).toBe(true)
    expect(notes.find(n => n.channel === 2)!.end).toBeGreaterThan(3)
  })

  it('respects a slash bass, seventh and minor tonic', () => {
    const notes = accompaniment('{key=Am}{4/4}\nN: 6 1 3 6 | 6 1 3 6 |||\nC: E7/G# | i |')
    expect(notes.filter(n => n.channel === 2).map(n => n.pitch % 12)).toEqual([8, 9])
    expect(new Set(notes.filter(n => n.start < 4).map(n => n.pitch % 12))).toEqual(new Set([4, 8, 11, 2]))
    expect(notes.filter(n => n.start === 4).map(n => n.pitch % 12)).toEqual([9, 0])
  })

  it('skips pickup and silent bars and groups compound time in threes', () => {
    const notes = accompaniment('{6/8}\nN: (5) | 1 3 5 | {rest=2} | 1 3 5 |||')
    expect(notes.filter(n => n.channel === 2).map(n => n.start)).toEqual([.5, 9.5])
    expect(notes.filter(n => n.channel === 3 && n.start < 9).map(n => n.start)).toEqual([.5, 1, 1.5, 2, 2.5, 3])
    expect(notes.every(n => n.start >= 9.5 || n.end <= 3.5)).toBe(true)
  })

  it('returns no accompaniment for an empty score', () => {
    expect(accompaniment('{key=C}{4/4}\nN: |||')).toEqual([])
  })
})
