import { expect, it } from 'vitest'
import { overlappingNoteEnds } from './performance-overlap.js'

it('matches exhaustive note overlaps across ties, simultaneous notes and half-open boundaries', () => {
  let seed = 31
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % 100 }
  const notes = [{ start: 0, end: 200 }, ...Array.from({ length: 150 }, () => {
    const start = random()
    return { start, end: start + random() / 7 }
  })]
  const spans = Array.from({ length: 250 }, (_, start) => ({ start: start / 3, end: (start + 1) / 3 }))
  const expected = spans.map(span => {
    const notesAtSpan = notes.filter(note => note.start < span.end && note.end > span.start)
    return notesAtSpan.length ? Math.max(...notesAtSpan.map(note => note.end)) : undefined
  })
  expect(overlappingNoteEnds(notes, spans)).toEqual(expected)
  expect(overlappingNoteEnds([{ start: 1, end: 2 }], [{ start: 0, end: 1 }, { start: 2, end: 3 }])).toEqual([undefined, undefined])
  expect(overlappingNoteEnds([], spans)).toEqual(spans.map(() => undefined))
})
