import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scoreSortMetadata } from './score-sort.ts'

test('catalog keys retain pronunciation, normalize Latin accents and ignore punctuation', () => {
  assert.deepEqual(['《春日练习》', 'Été 12', 'ABC', ''].map(title => scoreSortMetadata(title).titleSortKey),
    ['chunrilianxi', 'ete12', 'abc', ''])
})
