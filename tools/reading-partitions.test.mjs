import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeM3N } from '@m3n/notation'
import { readingPartitions, forceReadingPartition, hasExactMeasurePartition } from './lib/reading-partitions.mjs'

test('small-score oracle includes every partition exactly once, and rejects split or incomplete geometry', () => {
  for (let count = 1; count <= 10; count++) {
    const partitions = readingPartitions(count)
    assert.equal(partitions.length, 2 ** (count - 1))
    assert.equal(new Set(partitions.map(ends => ends.join(','))).size, partitions.length)
    for (const ends of partitions) assert.equal(ends.at(-1), count)
  }
  assert.equal(hasExactMeasurePartition([['a', 'b'], ['c']], [2, 3]), true)
  assert.equal(hasExactMeasurePartition([['a', 'a'], ['c']], [2, 3]), false)
  assert.equal(hasExactMeasurePartition([['a'], ['b'], ['c']], [2, 3]), false)
  assert.throws(() => readingPartitions(11), /1 to 10/)
})

test('forcing an oracle partition preserves musical data and the input object', () => {
  const score = analyzeM3N('{4/4}\nN: 1 2 3 4 | 5 6 7 1e | 1 2 3 4 |||\nL: 春 天 花 开 春 天 花 开 春 天 花 开').score
  const before = structuredClone(score), forced = forceReadingPartition(score, [1, 3])
  assert.deepEqual(score, before)
  assert.equal(forced.parts.get('score').melody[0].breakAfter, true)
  for (const measure of forced.parts.get('score').melody) delete measure.breakAfter
  assert.deepEqual(forced, score)
  assert.throws(() => forceReadingPartition(score, [1, 2]), /cover/)
})
