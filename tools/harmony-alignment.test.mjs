import assert from 'node:assert/strict'
import test from 'node:test'
import { alignMelodies } from './harmony-alignment.mjs'

const notes = pcs => pcs.map((pc, start) => ({ start, pc, duration: 1 }))
test('aligns a different beat unit and skips extra bars without reading any harmony', () => {
  const pcs = [0, 4, 7, 2, 5, 9, 4, 0, 11, 7, 2, 5, 9, 2, 7, 0]
  const piano = notes([3, 8, ...pcs.slice(0, 8), 1, 3, 6, 8, ...pcs.slice(8)])
    .map(n => ({ ...n, start: 2 * n.start, duration: 2 }))
  const { beats, rate } = alignMelodies(notes(pcs), piano)
  assert.equal(rate, 2)
  assert.equal(beats[0], 4.5)
  assert.equal(beats.at(-1), 43.5)
  assert.ok(beats.every(t => t == null || t < 20 || t > 28))
})

test('leaves unsupported or ambiguous regions unscored', () => {
  const pedal = notes(Array(20).fill(0))
  assert.ok(alignMelodies(pedal, pedal).beats.every(t => t === null))
  assert.ok(alignMelodies(notes([0, 4, 7, 5, 2]), notes([1, 3, 6, 8, 10])).beats.every(t => t === null))
})
