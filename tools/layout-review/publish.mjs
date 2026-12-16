// Package trusted, locally rendered audit snapshots for the Code Shell host.
// This is deliberately separate from the production app and its asset history.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'

const [directory, destination, baseline, candidate] = process.argv.slice(2)
if (!directory || !destination || !baseline) throw Error('Expected snapshot directory, site output, baseline and optional candidate')
const root = join(destination, 'layout-review')
function load(name) {
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw Error('Invalid snapshot name')
  const rows = new Map()
  for (const line of readFileSync(join(directory, name, 'index.jsonl'), 'utf8').trim().split('\n')) {
    const row = JSON.parse(line)
    if (!/^[01]-[01]-(movable|fixed|staff)-\d+$/.test(row.k) || rows.has(row.k)) throw Error('Invalid or duplicate snapshot key')
    rows.set(row.k, row)
  }
  return rows
}
const markup = (name, key) => gunzipSync(readFileSync(join(directory, name, key + '.gz')))
  .toString().replace(/<style>.*?<\/style>/gs, '')
const costs = ['fontSizeCost', 'spacingCrampedCost', 'spacingExpandedCost', 'spacingUnevenCost',
  'verticalCost', 'bottomWhitespaceCost', 'pageTurnCost']

function summarize({ compactLayout, sample }) {
  const { width, rows, pages, xs, acc, systems, ends } = sample
  const pageCost = (compactLayout ? 8 : 4) * (Math.sqrt(pages) - 1) / (Math.SQRT2 - 1)
  let dense = 0
  for (const line of xs) for (let i = 6; i < line.length; i++) {
    if (line.slice(i - 6, i + 1).reduce((a, b) => a + b, 0) < 7 * 17) dense++
  }
  return {
    w: width, p: pages, n: rows, s: xs.flat().filter(gap => gap < 16).length, d: dense,
    a: acc.filter(gap => gap < 6).length, c: sample.costs.totalCost + pageCost,
    v: costs.map(key => sample.costs[key] ?? 0),
    turn: ends.slice(0, -1).map(end => systems[end - 1][1].split('-').at(-1)).join(','),
  }
}

const reference = load(baseline)
const samples = candidate && load(candidate)
if (samples && samples.size !== reference.size) throw Error('Incomplete audit ' + candidate)
const rows = []
for (const [key, original] of reference) {
  const row = samples?.get(key)
  if (samples && (!row || original.title !== row.title)) throw Error('Mismatched score ' + key)
  rows.push([key, original.title, summarize(original), row && summarize(row)])
}
const delta = (row, key) => row[3][key] - row[2][key]
rows.sort((a, b) => (candidate
  ? delta(b, 'p') - delta(a, 'p') || delta(b, 'd') - delta(a, 'd')
  : b[2].c - a[2].c) || a[0].localeCompare(b[0]))
mkdirSync(root, { recursive: true })
for (const [key] of rows) {
  const a = markup(baseline, key), b = candidate && markup(candidate, key)
  writeFileSync(join(root, key + '.json'), JSON.stringify([a, a === b ? null : b]))
}
writeFileSync(join(root, 'index.json'), JSON.stringify({ baseline, candidate, rows }))
for (const font of ['BarlowSemiCondensed-Medium', 'NotoSansSC-Regular', 'Bravura']) {
  copyFileSync('packages/numbered-notation/src/font-assets/' + font + '.woff2', join(root, font + '.woff2'))
}
copyFileSync(new URL('index.html', import.meta.url), join(destination, 'layout-review.html'))
