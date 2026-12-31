// Local audit against the piano arrangement. Do not write reference chords
// back to the score, or expose them to the decoder.
import { createReadStream, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { analyzeM3N } from '../packages/notation/src/index.ts'
import { harmonyParts, inferHarmony, relativeMajorPitch } from '../packages/notation/src/chord-accompaniment.ts'
import { alignMelodies } from './harmony-alignment.mjs'
import { contextualCredit, mapReference, vocabularyId } from './harmony-distance.mjs'
import { referenceChord } from './harmony-review.mjs'

const files = JSON.parse(readFileSync(new URL('./harmony-project.json', import.meta.url)))
const disabled = new Set((process.env.HARMONY_DISABLE ?? '').split(',').filter(Boolean))
const input = process.argv[2]
if (!input) throw Error('Expected expanded POP909 piano JSONL')
const base = m => relativeMajorPitch(m.key)

function audit({ song, segments }, file) {
  const { score, semantics } = analyzeM3N(readFileSync(new URL('../src/scores/' + file, import.meta.url), 'utf8'))
  const parts = harmonyParts(score, semantics)
  const measures = parts.flat()
  const project = measures.flatMap(m => m.tones.map(t => ({
    pc: (t.pitchClass + 12 - base(m)) % 12, start: t.start, duration: t.duration,
  })))
  const frames = segments.flat()
  const piano = frames.flatMap(([vector, , , detail]) => detail.tones.map(([offset, duration, pc]) => ({
    start: detail.beat + Math.max(0, offset),
    duration: Math.min(vector.length / 12, offset + duration) - Math.max(0, offset), pc,
  })))
  const { rate, beats } = alignMelodies(project, piano, [.5, 1, 2, 2 / 3, 4 / 3])
  const answers = new Map()
  for (const [vector, root, quality, detail] of frames) {
    const ref = referenceChord(root, quality)
    if (!ref) continue
    for (let j = 0; j < vector.length / 12; j++) answers.set(detail.beat + j, { ref, minor: detail.minor, frame: detail.beat })
  }
  const spans = parts.flatMap(part => inferHarmony(part, disabled))
  let eligible = 0, rated = 0, hit = 0, credit = 0
  const timeline = []
  for (const { measure, chord } of spans) {
    if (measure.chord) continue
    const actual = { ...chord, root: (chord.root + 12 - base(measure)) % 12 }
    for (let i = Math.ceil(2 * measure.start - .5); (i + .5) / 2 < measure.end; i++) {
      eligible++
      const beat = beats[i]
      if (beat == null) continue
      const answer = answers.get(Math.floor(beat))
      if (!answer) continue
      const item = { ...answer, i, beat, actual, key: measure.key, section: measure.section }
      timeline.push(item)
    }
  }
  function context(i, field) {
    const current = timeline[i]
    function neighbor(step) {
      for (let j = i + step; timeline[j]; j += step) {
        const t = timeline[j]
        if (t.key !== current.key || t.section !== current.section || t.minor !== current.minor
            || t.i !== current.i + j - i || Math.abs(t.beat - timeline[j - step].beat) > rate) return
        const a = current[field], b = t[field]
        if (a.root !== b.root || a.intervals.join() !== b.intervals.join() || a.bass !== b.bass) return b
      }
    }
    return { minor: current.minor, before: neighbor(-1), after: neighbor(1), final: current.i === beats.length - 1 }
  }
  // Evaluate one continuous intersection at a time. Splitting the melody
  // into individual grid samples would hide sustained dissonance.
  const detail = []
  for (let j = 0; j < timeline.length;) {
    const { i, actual, ref, beat, frame } = timeline[j]
    let end = j + 1
    while (end < timeline.length && timeline[end].actual === actual && timeline[end].frame === frame
      && timeline[end].i === i + end - j && timeline[end].beat - timeline[end - 1].beat <= rate) end++
    const slots = end - j
    const stop = (i + slots) / 2
    const notes = project.flatMap((n, k) => {
      const duration = Math.min(stop, n.start + n.duration) - Math.max(i / 2, n.start)
      if (duration <= 0) return []
      const next = project[k + 1]
      return [{ pc: n.pc, duration, accent: n.start <= i / 2,
        next: next && Math.abs(next.start - n.start - n.duration) < 1e-7 && n.start + n.duration <= stop ? next.pc : undefined }]
    })
    const value = contextualCredit(ref, actual, notes, context(j, 'ref'), context(j, 'actual'))
    const mapped = mapReference(ref), choice = vocabularyId(actual)
    hit += slots * Number(mapped === choice)
    credit += slots * value
    rated += slots
    if (process.argv.includes('--detail')) detail.push({ start: i / 2, stop, beat, frame, ref, mapped, choice, value })
    j = end
  }
  return { song, file, rate, eligible, rated, hit, credit, ...(detail.length ? { detail } : {}) }
}

const seen = new Set()
for await (const line of createInterface({ input: createReadStream(input) })) {
  if (!line.trim()) continue
  const row = JSON.parse(line)
  if (!files[row.song]) continue
  if (row.source !== 'POP909-piano' || !Number.isFinite(row.segments[0]?.[0]?.[3]?.beat)) throw Error('Expected expanded piano data')
  if (seen.has(row.song)) throw Error('Duplicate ' + row.song)
  seen.add(row.song)
  console.log(JSON.stringify(audit(row, files[row.song])))
}
if (seen.size !== Object.keys(files).length) throw Error('Incomplete project references')
