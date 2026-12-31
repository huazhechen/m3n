// The reference projection depends only on the label, never on the decoded
// path. Both sides use relative-major coordinates, including in minor.
import { vocabulary } from '../packages/notation/src/harmony-vocabulary.ts'

const pitches = c => c.intervals.map(i => (c.root + i) % 12)
const fifths = (a, b) => {
  const d = (Math.abs(a.root - b.root) * 7) % 12
  return Math.min(d, 12 - d)
}

export function vocabularyId(chord) {
  return vocabulary.find(c => c.root === chord.root && c.intervals.join() === chord.intervals.join())?.id
}

export function mapReference(chord) {
  if (!chord || chord.none) return
  const { root, intervals } = chord
  const third = intervals[1]
  // Keep an actual suspension distinct from an added 11th over a third.
  if (third === 5 && (root === 7 || root === 0)) return root === 7 ? 10 : 11
  if (root === 4 && third === 4) return intervals.includes(10) ? 8 : 7
  if (root === 7 && third === 4 && intervals.includes(10)) return 9
  if (root === 11 && third === 3 && intervals[2] === 6) return 9 // rootless G7
  const simple = vocabulary.slice(0, 6)
  const sameRoot = simple.find(c => c.root === root)
  if (sameRoot) return sameRoot.id
  // For a foreign root, prefer common tones, then preservation of the
  // third quality, then circle distance. Table order breaks exact ties.
  const tones = pitches(chord)
  const rank = c => 20 * pitches(c).filter(n => tones.includes(n)).length
    + (third === c.intervals[1] ? 7 : 0) - fifths(chord, c)
  return simple.reduce((a, b) => rank(b) > rank(a) ? b : a).id
}

// Tonic, predominant, dominant and local dominant. In minor the natural
// subtonic and its seventh can lead to the relative major.
const majorRoles = ['T', 'P', 'T', 'P', 'D', 'T', 'A', 'A', 'D', 'D', 'T']
const minorRoles = ['T', 'P', 'D', 'P', 'A', 'T', 'D', 'D', 'A', 'A', 'T']

export function harmonyCredit(referenceId, actualId, minor = false) {
  const a = vocabulary[referenceId - 1], b = vocabulary[actualId - 1]
  if (!a || !b) throw Error('Expected two vocabulary IDs in 1..11')
  if (a === b) return 1
  const roles = minor ? minorRoles : majorRoles
  const left = roles[a.id - 1], right = roles[b.id - 1]
  const functionLoss = left === right ? 0 : [left, right].sort().join('') === 'AD' ? .5 : 1
  const common = pitches(a).filter(n => pitches(b).includes(n)).length
  const toneLoss = 1 - 2 * common / (a.intervals.length + b.intervals.length)
  return 1 - .25 * functionLoss - .25 * toneLoss - .15 * fifths(a, b) / 6
}
