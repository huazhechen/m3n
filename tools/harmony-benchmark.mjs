// Offline audit only. The decoder never receives reference chords or song IDs.
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { inferHarmony } from '../packages/notation/src/chord-accompaniment.ts'
import { review } from './harmony-review.mjs'

function counters() {
  return { songs: 0, scored: 0, frames: 0, root: 0, exact: 0, simpler: 0, substitute: 0,
    sameOther: 0, unknown: 0, chosenRisk: 0, referenceRisk: 0, bothRisk: 0, commonTones: 0, nonChord: 0,
    sustained: 0, clashes: 0, changes: 0, sevenths: 0 }
}
function audit(seq, counts) {
  if (seq.length % 2) throw Error('Expected complete bars')
  const bars = []
  for (let j = 0; j < seq.length; j += 2) {
    const tones = []
    for (const [i, duration] of [...seq[j][0], ...seq[j + 1][0]].entries()) {
      if (duration > .01) tones.push({ start: j * 2 + Math.floor(i / 12), duration, pitchClass: i % 12 })
    }
    bars.push({ start: j * 2, end: j * 2 + 4, key: 'C', count: 4, unit: 4, tempo: 95, tones, bassTones: [] })
  }
  const chords = inferHarmony(bars).flatMap(({ measure, chord }) =>
    Array((measure.end - measure.start) / 2).fill(chord))
  for (const [i, [beats, root, quality]] of seq.entries()) {
    if (root < 0) continue
    const chord = chords[i]
    const intervals = chord.intervals
    counts.frames++
    if (chord.root === root) counts.root++
    if (intervals.length > 3) counts.sevenths++
    if (i && chord.root !== chords[i - 1].root) counts.changes++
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
    stats.scored = Number(stats.frames > 0)
    const group = source + '/' + split
    if (!totals.has(group)) totals.set(group, counters())
    const sum = totals.get(group)
    for (const k of Object.keys(stats)) sum[k] += stats[k]
    console.log(JSON.stringify({ source, song, split, ...stats }))
  }
}
if (!seen.size) throw Error('Usage: node --import tsx tools/harmony-benchmark.mjs corpus.jsonl [...]')
for (const [group, stats] of totals) console.error(group, JSON.stringify(stats))
