// Offline audit only. The decoder never receives reference chords or song IDs.
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { inferHarmony } from '../packages/notation/src/chord-accompaniment.ts'
import { contextualCredit, harmonyCredit, mapReference, vocabularyId } from './harmony-distance.mjs'
import { substitution } from './harmony-substitution.mjs'
import { referenceChord, review } from './harmony-review.mjs'

const disabled = new Set((process.env.HARMONY_DISABLE ?? '').split(',').filter(Boolean))
for (const rule of disabled) {
  if (!['rhythm', 'ornaments', 'cadences', 'cycles', 'progressions', 'functions', 'joint', 'discovery', 'pitchContext'].includes(rule)) throw Error('Unknown rule ' + rule)
}

function counters() {
  return { songs: 0, scored: 0, frames: 0, root: 0, exact: 0, simpler: 0, substitute: 0,
    sameOther: 0, unknown: 0, chosenRisk: 0, referenceRisk: 0, bothRisk: 0, commonTones: 0, nonChord: 0,
    credit: 0, staticCredit: 0, rated: 0, mappedExact: 0, originalCredit: 0, originalRated: 0, unsupported: 0, empty: 0, sixBeat: 0, shifted: 0, eligibleChanges: 0, actualChanges: 0, matchedChanges: 0, sustained: 0, clashes: 0, changes: 0, sevenths: 0 }
}
function audit(seq, counts) {
  if (seq.length % 2) throw Error('Expected complete bars')
  if (!seq.length) return
  const half = seq[0][0].length / 12
  if (![2, 3].includes(half)) throw Error('Invalid frame length')
  const unit = half === 3 ? 8 : 4
  const step = 4 / unit
  const bars = []
  for (let j = 0; j < seq.length; j += 2) {
    const start = j * half * step
    const tones = []
    for (let h = 0; h < 2; h++) {
      const [beats, , , detail] = seq[j + h]
      if (detail) {
        for (const [offset, length, pitchClass] of detail.tones) {
          // A held note is present in both frames but enters the bar once.
          if (h && offset < 0) continue
          const from = Math.max(0, offset + h * half)
          const duration = Math.min(half * 2, offset + h * half + length) - from
          if (duration > .01) tones.push({ start: start + from * step, duration: duration * step, pitchClass })
        }
      } else for (const [i, duration] of beats.entries()) {
        if (duration > .01) tones.push({ start: start + (h * half + Math.floor(i / 12)) * step, duration: duration * step, pitchClass: i % 12 })
      }
    }
    tones.sort((a, b) => a.start - b.start)
    bars.push({ start, end: start + 2 * half * step, key: seq[j][3]?.minor ? 'Am' : 'C',
      count: half * 2, unit, tempo: 95, tones, bassTones: [] })
  }
  const chords = inferHarmony(bars, disabled).flatMap(({ measure, chord }) =>
    Array((measure.end - measure.start) / (half * step)).fill(chord))
  if (chords.length !== seq.length) throw Error('Incorrect decoded duration')
  const references = seq.map(([, root, quality]) => referenceChord(root, quality))
  // Use the neighbors outside each run of identical harmonies. Never bridge
  // an unknown label or the end of a segment to find a convenient cadence.
  function neighbors(path) {
    const out = []
    for (let i = 0; i < path.length;) {
      let end = i + 1
      while (end < path.length && path[i] && path[end]?.root === path[i].root
        && path[end].bass === path[i].bass && path[end].intervals.join() === path[i].intervals.join()) end++
      const context = { minor: seq[i][3]?.minor, before: path[i - 1], after: path[end], final: end === path.length }
      while (i < end) out[i++] = context
    }
    return out
  }
  const original = neighbors(references), proposed = neighbors(chords)
  for (const [i, [beats, root, quality, detail]] of seq.entries()) {
    if (root < 0) continue
    const chord = chords[i]
    const intervals = chord.intervals
    counts.frames++
    if (half === 3) counts.sixBeat++
    if (detail?.shift) counts.shifted++
    if (chord.root === root) counts.root++
    if (intervals.length > 3) counts.sevenths++
    if (i && chord.root !== chords[i - 1].root) counts.changes++
    if (i && seq[i - 1][1] >= 0) {
      const actual = root !== seq[i - 1][1]
      const predicted = chord.root !== chords[i - 1].root
      counts.eligibleChanges += Number(actual)
      counts.actualChanges += Number(predicted)
      counts.matchedChanges += Number(actual && predicted)
    }
    // The beat histogram cannot establish a within-beat resolution.
    const melody = detail ? detail.tones.flatMap(([offset, length, pc], k) => {
      const duration = Math.min(half, offset + length) - Math.max(0, offset)
      if (duration <= .01) return []
      const target = detail.tones[k + 1] ?? seq[i + 1]?.[3]?.tones[0]
      const joined = target && Math.abs(target[0] + (detail.tones[k + 1] ? 0 : half) - offset - length) < .05
      return [{ pc, duration, accent: offset <= .1, next: joined && length <= 1 && offset + length <= half ? target[2] : undefined }]
    }) : beats.flatMap((duration, slot) => duration > .01
      ? [{ pc: slot % 12, duration, accent: slot < 12 }] : [])
    if (!references[i]) counts.unsupported++
    else if (!melody.length) counts.empty++
    const score = substitution(references[i], chord, melody, original[i], proposed[i])
    if (score) {
      counts.originalCredit += score.credit
      counts.originalRated++
    }
    const mapped = mapReference(references[i])
    if (mapped) {
      const actual = vocabularyId(chord)
      if (!actual) throw Error('Decoded chord outside the tonal vocabulary')
      counts.mappedExact += Number(mapped === actual)
      counts.staticCredit += harmonyCredit(mapped, actual, detail?.minor)
      counts.credit += contextualCredit(references[i], chord, melody, original[i], proposed[i], score)
      counts.rated++
    }
    const notes = beats.flatMap((duration, slot) => duration >= .75 ? [slot % 12] : [])
    const agreed = j => seq[j]?.[1] === chords[j]?.root ? chords[j]?.root : undefined
    const { category, clashes } = review(notes, chord, root, quality, agreed(i - 1), agreed(i + 1))
    counts.sustained += notes.length
    counts.clashes += clashes
    counts[category]++
  }
}
const totals = new Map()
const seen = new Set()
for (const path of process.argv.slice(2)) {
  for await (const line of createInterface({ input: createReadStream(path) })) {
    if (!line.trim()) continue
    const { source, song, split, segments } = JSON.parse(line)
    const key = JSON.stringify([source, song])
    if (seen.has(key)) throw Error('Duplicate song ' + key)
    seen.add(key)
    const stats = counters()
    stats.songs++
    for (const seq of segments) audit(seq, stats)
    stats.scored = Number(stats.rated > 0)
    const group = source + '/' + split
    if (!totals.has(group)) totals.set(group, counters())
    const sum = totals.get(group)
    for (const k of Object.keys(stats)) sum[k] += stats[k]
    console.log(JSON.stringify({ source, song, split, metric: 'harmony11-context', ...stats }))
  }
}
if (!seen.size) throw Error('Usage: node --import tsx tools/harmony-benchmark.mjs corpus.jsonl [...]')
for (const [group, stats] of totals) console.error(group, JSON.stringify(stats))
