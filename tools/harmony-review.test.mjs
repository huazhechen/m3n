import assert from 'node:assert/strict'
import test from 'node:test'
import { review } from './harmony-review.mjs'

const subdominant = { root: 5, intervals: [0, 4, 7] }
const tonic = { root: 0, intervals: [0, 4, 7] }

test('separates compatible simplifications from missing or conflicting evidence', () => {
  assert.equal(review([0], tonic, 0, 'maj').category, 'exact')
  assert.equal(review([0], tonic, 0, 'maj7').category, 'simpler')
  assert.equal(review([11], tonic, 0, 'maj7').category, 'sameOther')
  assert.equal(review([], tonic, 9, 'min').category, 'unknown')
  assert.equal(review([0], tonic, 9, 'min/3').category, 'unknown')
})

test('an alternative needs compatible long notes and matching surrounding harmony', () => {
  assert.equal(review([5, 9], subdominant, 2, 'min7', 0, 7).category, 'substitute')
  assert.equal(review([5, 9], subdominant, 2, 'min7', 0).category, 'commonTones')
  assert.equal(review([2], subdominant, 2, 'min7', 0, 7).category, 'nonChord')
  assert.equal(review([4], tonic, 9, 'min', 7, 5).category, 'commonTones')
})

test('checks dissonance in both directions', () => {
  assert.equal(review([5], tonic, 5, 'maj').category, 'chosenRisk')
  assert.equal(review([5], subdominant, 0, 'maj').category, 'referenceRisk')
  assert.equal(review([1], tonic, 5, 'maj').category, 'bothRisk')
})
