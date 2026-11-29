import { expect, it } from 'vitest'
import { ScoreBreakPlanCache, ScoreRowGeometryCache, scoreNumbersEqual } from './row-geometry-cache.js'

it('reuses a row only when both its semantic context and every geometry input match', () => {
  const cache = new ScoreRowGeometryCache<object>(), value = { curve: [1 / 3, 7 / 9] }
  const coordinates = [1 / 3, 100, Infinity]
  cache.set('span:1-3:slur:next-row', coordinates, value)
  coordinates[0] = 9
  expect(cache.get('span:1-3:slur:next-row', [1 / 3 + Number.EPSILON, 100, Infinity])).toBe(value)
  expect(cache.get('span:1-3:slur:previous-row', [1 / 3, 100, Infinity])).toBeUndefined()
  expect(cache.get('span:1-3:slur:next-row', [1 / 3, 100.000001, Infinity])).toBeUndefined()
  expect(cache.get('span:1-3:slur:next-row', [1 / 3, 100])).toBeUndefined()
  expect(value.curve).toEqual([1 / 3, 7 / 9])
  expect(scoreNumbersEqual(NaN, NaN)).toBe(false)
  expect(scoreNumbersEqual(Infinity, -Infinity)).toBe(false)
})

it('deduplicates complete partitions without aliasing reordered or split rows', () => {
  const cache = new ScoreBreakPlanCache<object>(), value = {}
  cache.set(['a,b', 'c'], value)
  expect(cache.get(['a,b', 'c'])).toBe(value)
  expect(cache.get(['a', 'b,c'])).toBeUndefined()
  expect(cache.get(['c', 'a,b'])).toBeUndefined()
  expect(cache.get(['a,b:fragment', 'c'])).toBeUndefined()
})

it('requires exact producing inputs when a later solve could amplify their differences', () => {
  const cache = new ScoreRowGeometryCache<object>(Object.is), value = {}
  cache.set('prepared-measures', [1, 100, -0], value)
  expect(cache.get('prepared-measures', [1, 100, -0])).toBe(value)
  expect(cache.get('prepared-measures', [1 + Number.EPSILON, 100, -0])).toBeUndefined()
  expect(cache.get('prepared-measures', [1, 100, 0])).toBeUndefined()
})
