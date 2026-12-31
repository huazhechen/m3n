import assert from 'node:assert/strict'
import test from 'node:test'
import { vocabulary } from '../packages/notation/src/harmony-vocabulary.ts'
import { chordDistance, contextualCredit, harmonyCredit, mapReference, vocabularyId } from './harmony-distance.mjs'
import { referenceChord } from './harmony-review.mjs'

test('all eleven symbols map to themselves and only the mapped identity earns full credit', () => {
  for (const a of vocabulary) {
    assert.equal(vocabularyId(a), a.id)
    assert.equal(mapReference(a), a.id)
    for (const b of vocabulary) for (const minor of [false, true]) {
      const score = harmonyCredit(a.id, b.id, minor)
      assert.equal(score, harmonyCredit(b.id, a.id, minor))
      assert.equal(score === 1, a.id === b.id)
      assert.ok(score >= 0 && score <= 1)
    }
  }
  assert.throws(() => harmonyCredit(12, 1))
})

test('projects inversions, upper extensions and foreign roots independently of the prediction', () => {
  for (const [root, quality, id] of [
    [0, 'maj9/3', 1], [2, 'min11', 2], [4, 'minmaj7', 3], [5, 'min', 4],
    [7, 'sus2', 5], [9, 'min7', 6], [4, 'maj7', 7], [4, '9', 8],
    [7, '11', 9], [11, 'dim', 9], [7, 'sus4(b7)', 10], [0, 'sus4', 11],
  ]) assert.equal(mapReference(referenceChord(root, quality)), id)
  for (let root = 0; root < 12; root++) {
    for (const quality of ['maj', 'min', 'min7', 'dim', 'aug', '7', 'sus2', 'sus4']) {
      assert.ok(vocabulary.some(c => c.id === mapReference(referenceChord(root, quality))))
    }
  }
  assert.equal(mapReference({ none: true }), undefined)
  assert.equal(mapReference(undefined), undefined)
})

test('recognizes close substitutes and mode-dependent function', () => {
  assert.ok(harmonyCredit(2, 4) > harmonyCredit(2, 1))
  assert.ok(harmonyCredit(5, 9) > harmonyCredit(5, 6))
  assert.ok(harmonyCredit(3, 7, true) > harmonyCredit(3, 7, false))
})

test('keeps borrowed minor thirds distinct even when the reference has to be projected', () => {
  const F = referenceChord(5, 'maj'), Fm = referenceChord(5, 'min'), Am = referenceChord(9, 'min')
  assert.equal(mapReference(F), mapReference(Fm))
  assert.ok(chordDistance(F, Fm) > chordDistance(F, Am))
  assert.equal(chordDistance(F, Fm), chordDistance(Fm, F))
  assert.ok(chordDistance(F, Am) > chordDistance(referenceChord(5, 'maj7'), Am))
  const notes = [{ pc: 9, duration: 1 }, { pc: 0, duration: 1 }]
  assert.ok(contextualCredit(Fm, F, notes) < contextualCredit(F, Am, notes))
})

test('uses the surrounding cadence and actual melody for the same pair of chords', () => {
  const F = referenceChord(5, 'maj'), Am = referenceChord(9, 'min')
  const C = referenceChord(0, 'maj'), G = referenceChord(7, 'maj'), Dm = referenceChord(2, 'min')
  const notes = [{ pc: 9, duration: 1 }]
  const prepare = { before: C, after: G }
  assert.ok(contextualCredit(F, Am, notes, prepare) < contextualCredit(F, Am, notes, { before: G, after: Dm }))
  assert.ok(contextualCredit(F, Am, [{ pc: 5, duration: 1 }], prepare) < contextualCredit(F, Am, notes, prepare))
  assert.equal(contextualCredit(referenceChord(2, 'min7'), Dm, notes), 1)
})
