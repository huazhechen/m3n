import { describe, expect, it } from 'vitest'
import { compileChordAccompaniment } from './chord-accompaniment.js'
import { parseM3NDocument } from './m3n-direct.js'

const accompaniment = (source: string) => compileChordAccompaniment(parseM3NDocument(source))

describe('chord accompaniment', () => {
  it('produces a restrained low pulse and chordal response for a synthetic melody', () => {
    const notes = accompaniment('{4/4}{120qpm}{C}\nN: 1 3 5 1 | 5 4 3 2 |||')
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.every(note => note.pitch >= 36 && note.pitch <= 59)).toBe(true)
    expect(notes.every(note => note.channel === 2 || note.channel === 3)).toBe(true)
    expect(notes.some(note => note.start === 0 && note.channel === 2)).toBe(true)
  })

  it('honors explicit chord symbols and N.C.', () => {
    const notes = accompaniment('{4/4}{120qpm}{C}\nN: 1 3 5 1 | 1 3 5 1 |||\nC: G | N.C. |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 7)).toBe(true)
    expect(notes.some(note => note.start >= 4)).toBe(false)
  })

  it('changes explicit chords at their written onset within a measure', () => {
    const notes = accompaniment('{key=C}{4/4}{C}\nN: 1 1 5 5 |||\nC: I (IV) |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 0)).toBe(true)
    expect(notes.some(note => note.start === 3 && note.pitch % 12 === 5)).toBe(true)
  })

  it('returns no accompaniment for an empty score', () => {
    expect(accompaniment('{4/4}{C}\nN: |||')).toEqual([])
  })
})
