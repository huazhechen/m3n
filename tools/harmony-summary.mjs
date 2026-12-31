// Summarize one fixed corpus or one listener's independent grades at a time.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ratio = (a, b) => b > 0 ? a / b : null
const average = rows => ratio(rows.reduce((s, n) => s + n, 0), rows.length)

export function summary(rows, numerator = 'credit', denominator = 'rated') {
  const sum = key => rows.reduce((n, row) => n + row[key], 0)
  const scores = rows.filter(r => r[denominator] > 0)
    .map(r => r[numerator] / r[denominator]).sort((a, b) => a - b)
  return {
    songs: rows.length, ratedSongs: scores.length, atLeast80: scores.filter(n => n >= .8).length,
    below80: scores.filter(n => n < .8).length, minimum: scores[0] ?? null, weighted: ratio(sum(numerator), sum(denominator)),
    mean: average(scores), worstDecile: average(scores.slice(0, Math.ceil(scores.length / 10))),
  }
}

// The evaluation plan fixes required time and phrase boundaries in advance.
// All timestamps are in seconds. Missing accompaniment is E even without a grade.
export function listening({ required, reference, predicted, boundaries = [], grades }) {
  const tracks = [required, reference, predicted, grades]
  for (const track of tracks) {
    for (const [i, [start, end]] of track.entries()) {
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end ||
          (i > 0 && start < track[i - 1][1])) throw Error('Unordered or overlapping spans')
    }
  }
  const edges = [...new Set([...boundaries, ...tracks.flatMap(t => t.flatMap(([a, b]) => [a, b]))])].sort((a, b) => a - b)
  const active = (track, t) => track.find(([a, b]) => a <= t && b > t)
  const time = { A: 0, B: 0, C: 0, D: 0, E: 0 }
  for (let i = 1; i < edges.length; i++) {
    const t = edges[i - 1]
    if (!active(required, t)) continue
    const grade = active(predicted, t) ? active(grades, t)?.[2] : 'E'
    if (!Object.hasOwn(time, grade)) throw Error('Missing or invalid listening grade at ' + t)
    time[grade] += edges[i] - t
  }
  const main = time.A + time.B + time.C
  return { ...time, main, usable: main + time.D, duration: main + time.D + time.E }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, mode] = process.argv.slice(2)
  if (!file || (mode && mode !== '--listening')) throw Error('Usage: node tools/harmony-summary.mjs results.jsonl [--listening]')
  const rows = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
  const seen = new Set()
  for (const { source, song } of rows) {
    const key = JSON.stringify([source, song])
    if (!song || seen.has(key)) throw Error('Missing or duplicate song ' + key)
    seen.add(key)
  }
  if (mode) {
    const times = rows.map(listening)
    console.log({ ABC: summary(times, 'main', 'duration'), ABCD: summary(times, 'usable', 'duration') })
  } else {
    const sum = key => rows.reduce((n, row) => n + row[key], 0)
    if (new Set(rows.map(row => row.metric)).size > 1) throw Error('Mixed harmony metrics')
    const mapped = rows[0]?.metric?.startsWith('harmony11') ? {
      ...(rows[0].metric === 'harmony11-context' ? { staticCredit: ratio(sum('staticCredit'), sum('rated')) } : {}),
      mappedExact: ratio(sum('mappedExact'), sum('rated')),
      originalCredit: ratio(sum('originalCredit'), sum('originalRated')),
    } : {}
    console.log({ ...summary(rows), ...mapped, coverage: ratio(sum('rated'), sum('frames')),
      root: ratio(sum('root'), sum('frames')), exact: ratio(sum('exact'), sum('frames')),
      clashRate: ratio(sum('clashes'), sum('sustained')),
      changePrecision: ratio(sum('matchedChanges'), sum('actualChanges')),
      changeRecall: ratio(sum('matchedChanges'), sum('eligibleChanges')) })
  }
}
