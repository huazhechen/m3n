import { expect, it } from 'vitest'
import { indexSourceRanges, sourceRangesCovering, sourceRangesWithin } from './source-range-index.js'

it('matches exhaustive containment with nested, unbounded and unordered source ranges', () => {
  let seed = 19
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % 100 }
  const ranges = [{ start: -Infinity, end: Infinity }, ...Array.from({ length: 100 }, () => {
    const start = random(), end = start + random()
    return { start, end }
  })]
  const index = structuredClone(indexSourceRanges(ranges, value => value))
  for (let start = 0; start < 150; start++) {
    expect(sourceRangesCovering(index, start)).toEqual(ranges.filter(item => item.start <= start && start < item.end))
    const end = start + 7
    expect(sourceRangesCovering(index, start, end)).toEqual(ranges.filter(item => item.start <= start && item.end >= end))
    expect(sourceRangesWithin(index, start, end)).toEqual(ranges.filter(item => item.start >= start && item.end <= end))
  }
  expect(sourceRangesCovering(indexSourceRanges([], () => ({ start: 0, end: 0 })), 0)).toEqual([])
})
