import assert from 'node:assert/strict'
import test from 'node:test'
import { referenceChord, review } from './harmony-review.mjs'
import { substitution } from './harmony-substitution.mjs'
import { listening, summary } from './harmony-summary.mjs'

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


const ii = referenceChord(2, 'min')
const V = referenceChord(7, 'maj')
const shared = [{ pc: 5, duration: 1, accent: true }, { pc: 9, duration: 1 }]
const context = { before: tonic, after: V }

test('weighs the same substitution differently for common, characteristic and clashing tones', () => {
  const replace = notes => substitution(ii, subdominant, notes, context)
  assert.equal(replace(shared).preferred, 'either')
  assert.equal(replace([{ pc: 2, duration: 2 }]).preferred, 'reference')
  assert.equal(replace([{ pc: 0, duration: 2 }]).preferred, 'candidate')
  assert.ok(replace(shared).credit > replace([{ pc: 2, duration: 2 }]).credit)
  assert.equal(replace([{ pc: 6, duration: 2 }]).credit, 0)
  assert.equal(replace([]), undefined)
})

test('checks both connections and does not reward damaging a cadence', () => {
  const minor = referenceChord(9, 'min')
  assert.equal(substitution(ii, subdominant, shared, { before: minor, after: V }).preferred, 'reference')
  assert.equal(substitution(ii, subdominant, shared, { before: tonic, after: tonic }).preferred, 'candidate')
  const final = [{ pc: 0, duration: 2 }]
  assert.ok(substitution(tonic, minor, final, { before: V, final: true }).credit
    < substitution(tonic, minor, final, { before: V, after: subdominant }).credit)
  assert.equal(substitution(ii, { none: true }, shared).credit, 0)
})

test('penalizes lost resolutions and sustained clashes even under matching symbols', () => {
  const seventh = referenceChord(7, '7')
  const note = { pc: 5, duration: 1 }
  const resolved = substitution(seventh, V, [{ ...note, next: 4 }])
  assert.ok(resolved.losesResolution)
  const exact = substitution(V, V, [{ pc: 0, duration: 2 }])
  assert.equal(exact.credit, 0)
  assert.equal(exact.preferred, 'review')
  assert.equal(exact.candidate.risk, 1)
})

test('grades the union of boundaries by time, retaining missed accompaniment and excluding planned silence', () => {
  const plan = { required: [[0, 4], [6, 9]], reference: [[0, 2], [2, 4], [6, 9]],
    predicted: [[0, 3], [6, 9]], boundaries: [1, 7], grades: [[0, 3, 'C'], [6, 9, 'D']] }
  const r = listening(plan)
  assert.deepEqual(r, { A: 0, B: 0, C: 3, D: 3, E: 1, main: 3, usable: 6, duration: 7 })
  assert.deepEqual(listening({ ...plan, predicted: [[0, 1], [1, 3], [6, 9]] }), r)
  assert.throws(() => listening({ ...plan, grades: [] }), /Missing/)
  assert.deepEqual(summary([{ credit: 3, rated: 3 }, { credit: 0, rated: 1 }]),
    { songs: 2, ratedSongs: 2, atLeast80: 1, below80: 1, minimum: 0, weighted: .75, mean: .5, worstDecile: 0 })
})

test('reads extensions and charges for losing an inversion without inventing unsupported labels', () => {
  const chord = referenceChord(0, 'maj(9)/3')
  assert.deepEqual(chord, { root: 0, intervals: [0, 4, 7, 2], bass: 4 })
  const notes = [{ pc: 0, duration: 1 }]
  assert.ok(substitution(chord, tonic, notes, context).credit
    < substitution(chord, { ...tonic, bass: 4 }, notes, context).credit)
  assert.equal(referenceChord(0, 'maj/inv'), undefined)
  assert.equal(referenceChord(2, 'min9(no5)'), undefined)
  assert.equal(referenceChord(-1, 'maj'), undefined)
})

test('protects the minor tonic at the end of a phrase', () => {
  const minor = referenceChord(9, 'min')
  const notes = [{ pc: 4, duration: 1 }]
  assert.ok(substitution(minor, tonic, notes, { minor: true, final: true }).credit
    < substitution(minor, tonic, notes, { minor: true }).credit)
})
