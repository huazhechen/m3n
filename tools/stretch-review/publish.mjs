// Package trusted, locally rendered audit snapshots for the Code Shell host.
// This is deliberately separate from the production app and its asset history.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'

const [directory, destination] = process.argv.slice(2)
if (!directory || !destination) throw Error('Expected a snapshot directory and a site output directory')
const root = join(destination, 'stretch-67f12107')
const load = name => new Map(readFileSync(join(directory, name + '.jsonl'), 'utf8').trim().split('\n').map(line => {
  const row = JSON.parse(line)
  if (!/^[01]-[01]-(movable|fixed|staff)-\d+$/.test(row.k)) throw Error('Invalid snapshot key')
  return [row.k, row]
}))
const markup = (name, key) => gunzipSync(readFileSync(join(directory, name, key + '.gz')))
  .toString().replace(/<style>.*?<\/style>/gs, '')
const costs = ['fontSizeCost', 'spacingCrampedCost', 'spacingExpandedCost', 'spacingUnevenCost',
  'verticalCost', 'bottomWhitespaceCost', 'pageTurnCost']

function summarize(row, sample) {
  const { width, rows, pages, xs, acc, systems, ends } = sample
  const pageCost = (row.compactLayout ? 8 : 4) * (Math.sqrt(pages) - 1) / (Math.SQRT2 - 1)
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

const baseline = load('v4'), continuous = load('solof')
for (const [variant, name] of Object.entries({ solo: 'solo', optimized: 'soft', square: 'sq' })) {
  const path = variant === 'solo' ? root : join(root, variant)
  mkdirSync(path, { recursive: true })
  const index = []
  for (const paged of [true, false]) {
    const from = paged ? 'v4' : 'dualf'
    const to = paged ? name : name + 'f'
    const reference = paged ? baseline : continuous
    const samples = load(to)
    if (samples.size !== reference.size) throw Error('Incomplete audit ' + to)
    for (const [key, row] of samples) {
      const original = reference.get(key)
      if (original?.title !== row.title) throw Error('Mismatched score ' + key)
      index.push([key, row.title, summarize(original, original[from]), summarize(row, row[to])])
      const a = markup(from, key), b = markup(to, key)
      writeFileSync(join(path, key + '.json'), JSON.stringify([a, a === b ? null : b]))
    }
  }
  const delta = (row, key) => row[3][key] - row[2][key]
  index.sort((a, b) => variant === 'square'
    ? delta(b, 'p') - delta(a, 'p') || delta(b, 'd') - delta(a, 'd')
    : delta(b, 'c') - delta(a, 'c'))
  writeFileSync(join(path, 'index.json'), JSON.stringify(index))
}
for (const font of ['BarlowSemiCondensed-Medium', 'NotoSansSC-Regular', 'Bravura']) {
  copyFileSync('packages/numbered-notation/src/font-assets/' + font + '.woff2', join(root, font + '.woff2'))
}
copyFileSync(new URL('index.html', import.meta.url), join(destination, 'stretch-67f12107.html'))
