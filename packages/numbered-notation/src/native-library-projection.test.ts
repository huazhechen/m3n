import { parseM3NDocument, scoreEventIds } from '@m3n/notation'
import { expect, it } from 'vitest'
import { DefaultTextMeasurer } from './native-measure.js'
import { projectNativeScore } from './native-model.js'

it.each([
  '{4/4}\nN: 1~ 1 2 3 | {rest=2} | 4 5 6 7 |||',
  '{2/4}\nN: ||: [123:2] |\nL1: 春天好\nL2: 秋天好\n---V1\nN: 4 5 :||\n---V2\nN: 6 7 |||',
  '{2/4}\nN: 1 2 | {key=G}3 4 |||\nB: 1d^ | 5d^ |',
])('projects event identities and tuplet slots without reparsing or mutation: %s', source => {
  const textMeasurer = new DefaultTextMeasurer()
  const document = parseM3NDocument(source)
  const before = structuredClone(document), ids = scoreEventIds(document)
  Object.defineProperty(document, 'source', { get() { throw new Error('projection must not reparse source') } })
  const projection = projectNativeScore(document, { textMeasurer })
  const slots = new Map<string, Set<number>>()
  for (const glyph of projection.glyphs) {
    if (!glyph.event) continue // Multi-bar rests have no source event.
    if (!slots.has(glyph.xmlId)) slots.set(glyph.xmlId, new Set())
    slots.get(glyph.xmlId)!.add(glyph.slot)
  }
  expect([...slots.keys()].sort()).toEqual([...ids.values()].sort())
  for (const [event, id] of ids) {
    if (event.kind === 'tuplet') expect(slots.get(id)!.size, id).toBe(event.pitches.length)
  }
  expect(new Set(projection.glyphs.map(glyph => glyph.id)).size).toBe(projection.glyphs.length)
  expect(projection.diagnostics.filter(item => item.severity === 'error')).toEqual([])
  expect([...document.parts]).toEqual([...before.parts])
})
