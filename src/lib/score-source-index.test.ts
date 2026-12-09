import { expect, it } from 'vitest'
import { createScoreSourceIndex } from './score-source-index'
import type { ScoreSourceRange } from '@m3n/notation'

it('preserves first overlapping event, duplicate ID and original-order whitespace fallback', () => {
  const ranges: ScoreSourceRange[] = [
    { xmlId: 'tuplet', sourceStart: 10, sourceEnd: 18 },
    { xmlId: 'tuplet-n1', sourceStart: 10, sourceEnd: 18 },
    { xmlId: 'tuplet', sourceStart: 40, sourceEnd: 42 },
    { xmlId: 'bass', sourceStart: 25, sourceEnd: 29 },
    { xmlId: 'melody', sourceStart: 2, sourceEnd: 5 },
  ]
  const index = createScoreSourceIndex(ranges)
  for (let position = -1; position < 45; position++) {
    const expected = ranges.find(range => range.sourceStart <= position && position < range.sourceEnd)
      ?? ranges.filter(range => range.sourceStart < position).at(-1)
    expect(index.at(position)).toBe(expected)
  }
  for (const id of ['tuplet', 'tuplet-n1', 'bass', 'melody', 'missing'])
    expect(index.byId.get(id)).toBe(ranges.find(range => range.xmlId === id))
  expect(createScoreSourceIndex([]).at(0)).toBeUndefined()
})
