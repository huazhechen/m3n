import { systemScoreFont } from './lib/system-score-font.mjs'
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const output = argument('output')
if (!output) throw new Error('Usage: node --import tsx tools/audit-ending-widths.mjs --output=REPORT.json [--compare=BEFORE.json]')
const before = argument('compare') ? JSON.parse(readFileSync(argument('compare'), 'utf8')) : undefined
mkdirSync(dirname(output), { recursive: true })
// Import only after rebuilding: package exports must match this source tree.
execFileSync('npm', ['run', 'build:packages'], { stdio: 'inherit' })
const { parseM3NDocument } = await import('@m3n/notation')
const { NumberedLayoutTask, NumberedTextMeasurementCache } = await import('@m3n/numbered-notation')
const { selectBestWidth, exactScoreWidthPolicy } = await import('@m3n/numbered-notation/layout')
const { measureNumberedWidth, prepareNumberedWidth } = await import('@m3n/numbered-notation/width-measurement')
const { prepareFontDesigns } = await import('../packages/numbered-notation/dist/font-design.js')
const fontRoot = 'packages/numbered-notation/src/font-assets/'
const fonts = JSON.parse(readFileSync(fontRoot + 'manifest.json', 'utf8')).fonts
const cjk = systemScoreFont()
await prepareFontDesigns([...fonts.map(font => ({ ...font, url: '', data: new Uint8Array(readFileSync(fontRoot + font.file)) })), cjk])
const files = ['scores', 'works', 'examples'].flatMap(scope => readdirSync('src/' + scope)
  .filter(file => file.endsWith('.m3n')).sort().map(file => scope + '/' + file))
const entries = []
const report = {
  complete: false, revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  fontHashes: [...fonts, cjk].map(({ file, sha256 }) => ({ file, sha256 })), scope: files,
  definition: 'Final score row, slack > 1e-6; optimum paged width 540..720 step 5; single spacing floor; system CJK font geometry', entries,
}
if (before && JSON.stringify(before.fontHashes) !== JSON.stringify(report.fontHashes)) throw new Error('Comparison requires identical font bytes')
const summarize = rows => ({ scores: rows.length, short: rows.filter(row => row.slack > 1e-6).length,
  over20Percent: rows.filter(row => row.slack > .2).length })
function save(complete = false) {
  report.complete = complete
  report.summary = summarize(entries)
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
}
for (const file of files) {
  const started = performance.now()
  const source = readFileSync('src/' + file, 'utf8'), score = parseM3NDocument(source)
  const sourceHash = createHash('sha256').update(source).digest('hex')
  const old = before?.entries.find(entry => entry.file === file)
  if (before && old?.sourceHash !== sourceHash) throw new Error(`Comparison input changed: ${file}`)
  const settings = { layoutTask: new NumberedLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache() }
  const result = await selectBestWidth((width, candidatePolicy) => measureNumberedWidth(score, width, { settings, candidatePolicy }).candidate,
    { prune: true, candidatePolicy: exactScoreWidthPolicy,
      prepareCandidate: (width, candidatePolicy) => prepareNumberedWidth(score, width, { settings, candidatePolicy }) })
  const best = result.best
  const fixed = old ? measureNumberedWidth(score, old.width, { settings }).candidate : undefined
  entries.push({ file, title: score.title, sourceHash, width: best.width, pages: best.pageCount, rows: best.rows,
    slack: best.lastLineSlack, fill: 1 - best.lastLineSlack, totalCost: best.totalCost, spacingCost: best.spacingCost,
    ...(fixed ? { atOriginalWidth: { width: old.width, slack: fixed.lastLineSlack, fill: 1 - fixed.lastLineSlack,
      pages: fixed.pageCount, rows: fixed.rows, totalCost: fixed.totalCost } } : {}), searchMs: performance.now() - started })
  save()
  console.log(`${entries.length}/${files.length} ${file}: ${best.width}px ${best.pageCount}p fill=${((1 - best.lastLineSlack) * 100).toFixed(2)}%`)
}
if (before) {
  if (!before.complete || before.entries.length !== entries.length) throw new Error('Comparison requires a complete baseline with identical score scope')
  report.comparison = { before: before.summary, after: report.summary,
    atOriginalWidths: summarize(entries.map(entry => entry.atOriginalWidth)),
    changedWidths: entries.filter(entry => entry.width !== before.entries.find(old => old.file === entry.file).width).length,
    changed: entries.filter(entry => Math.abs(entry.slack - before.entries.find(old => old.file === entry.file).slack) > 1e-6)
      .map(entry => ({ file: entry.file, before: before.entries.find(old => old.file === entry.file), after: entry })) }
}
save(true)
console.log(JSON.stringify(report.summary))
