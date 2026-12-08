import { systemScoreFont } from './lib/system-score-font.mjs'
/** Synthetic policy calibration; run after npm run build:packages, with node --import tsx. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseM3NDocument } from '@m3n/notation'
import { scoreSpacingRows } from '../packages/numbered-notation/dist/layout/quality.js'
import { scoreLayoutConfig } from '../packages/numbered-notation/dist/score-layout-config.js'
import { prepareFontDesigns } from '../packages/numbered-notation/dist/font-design.js'
import { layoutNativeScore } from '../packages/numbered-notation/dist/native-layout.js'
import { prepareStaffScore } from '../packages/score-renderer/dist/staff/staff-score.js'

const selectedCost = scoreLayoutConfig.page.endingWhitespaceCost
const cases = []
// Interval ratios, row counts and notation scale vary independently. Labels
// express the product preference, rather than fitting to existing songs.
for (const scale of [1, 1.125]) for (const count of [1, 3, 7, 15, 31]) {
  const comfort = { reference: 16 * scale, tight: 8 * scale, minimum: 16 * scale, maximum: 24 * scale }
  const row = (gap, width = 1000) => ({ gap: gap * scale, gaps: Array(8).fill(gap * scale), width, available: 1000 })
  for (const inherited of [16, 20, 24]) for (const factor of [1, 1.25, 1.5, 2, 3, 4, 8, 16]) {
    const preceding = Array.from({ length: count }, () => row(inherited))
    const short = { ...row(inherited, 250), ending: true }, full = { ...row(24 * factor), ending: true }
    const benefit = scoreSpacingRows([...preceding, full], comfort).spacingCost
      - scoreSpacingRows([...preceding, short], comfort).spacingCost + selectedCost
    cases.push({ scale, rows: count + 1, inherited, factor, benefit,
      expected: factor <= 1.5 ? 'fill' : factor >= 8 ? 'short' : 'boundary' })
  }
}
const sweep = [.01, .05, .1, .2, .3, .5, .75, 1, 2, 3].map(cost => ({ cost,
  moderateShort: cases.filter(c => c.expected === 'fill' && c.benefit > cost).length,
  extremeFull: cases.filter(c => c.expected === 'short' && c.benefit <= cost).length,
  boundaryShort: cases.filter(c => c.expected === 'boundary' && c.benefit > cost).length }))
const admissible = { minimum: Math.max(...cases.filter(c => c.expected === 'fill').map(c => c.benefit)),
  maximumExclusive: Math.min(...cases.filter(c => c.expected === 'short').map(c => c.benefit)) }
assert(selectedCost >= admissible.minimum && selectedCost < admissible.maximumExclusive)

const fontRoot = 'packages/numbered-notation/src/font-assets/'
await prepareFontDesigns([...JSON.parse(readFileSync(fontRoot + 'manifest.json', 'utf8')).fonts
  .map(font => ({ ...font, url: '', data: new Uint8Array(readFileSync(fontRoot + font.file)) })), systemScoreFont()])
const geometry = []
for (const tail of ['1', '(1 2)']) for (const width of [540, 640, 720]) for (const paged of [false, true]) {
  const document = parseM3NDocument(`{1/4}\nN: (((1 2 3 4 4 5 6 7))) | {br} ${tail} |||`)
  const numbered = layoutNativeScore(document, { width, paged, pageMargin: 0 })
  const staff = (await prepareStaffScore(document, { width, paged })).layoutInfo()
  assert.equal(numbered.systems.length, 2)
  assert.equal(staff.lines.length, 2)
  const last = numbered.systems.at(-1), line = staff.lines.at(-1)
  const result = { tail, width, paged, numberedFill: last.targetWidth / last.availableWidth,
    staffFill: line.target / staff.availableWidth }
  assert(result.numberedFill < .25 && result.staffFill < .25, 'Unavoidable tiny tails must remain short')
  geometry.push(result)
}
const report = { selectedCost, profiles: cases.length, sweep, admissible, geometry }
const output = process.argv.find(arg => arg.startsWith('--output='))?.slice(9)
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
