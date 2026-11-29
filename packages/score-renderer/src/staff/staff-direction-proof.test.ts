import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation } from './staff-engine.js'
import { createStaffMeasureMinimum, planStaffLines } from './line-layout.js'
import { engraveStaffSystems } from './staff-system.js'
import { staffDirectionProof } from './staff-direction-proof.js'
import type { MeasureText } from './layout-svg.js'

const measure: MeasureText = (text, size) => ({ width: text.length * size / 2, left: 0, right: text.length * size / 2, ascent: size * .8, descent: size * .2 })

it.each([
  '{4/4}\nN: {text=轻柔}{lg}1ee ((3 2e 2e 2e)) 4 5 6{/} | {text=继续}[123:2] 4 5 6 | 1# 2 3 4 |||',
  '{3/4}\nN: {text=长一点的说明}1ee ((7 1e 7 1e)) 1d | {text=下句}[13:h] 2 3 |||\nL: 春 夏 秋 冬 山 川 天 地',
  '{4/4}\nN: ||: 1ee 2 3 4 | ((3 1e 2e 3e)) 4 5 6 :|||\nL1: Twin-kle lit-tle star up a-bove the world\nL2: 春%(吹来)了 山川天地风云',
  '{4/4}\nN: 1~ 1 2 0 | 1ee 2ee 3ee 4ee |||\nL: 春+风来 (起来)%天地',
])('compiled directional witnesses remain actual ink through width changes: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score), preparation = createStaffPreparation(doc)
  const minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [528, 618, 720]) for (const spacing of [.8, 1.2, 1.6]) for (const equalMeasures of [false, true]) {
    doc.score.equalMeasures = equalMeasures
    const lines = planStaffLines(doc, width, equalMeasures, measure, spacing, minimum)
    const bounds = lines.map(line => staffDirectionProof(line,width,spacing,equalMeasures,preparation,measure)!)
    const actual = engraveStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    bounds.forEach((block, index) => {
      const row = actual[index]!, lower = block.lowerBoundGeometry!
      expect(lower.top).toBeGreaterThanOrEqual(row.ink.top - 1e-8)
      expect(lower.bottom).toBeLessThanOrEqual(row.ink.bottom + 1e-8)
      for (const [pieces, field] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const) for (const piece of pieces)
        expect(row.spacingPieces.some(actual => actual.left <= piece.left + 1e-8 && actual.right >= piece.right - 1e-8
          && (field === 'top' ? actual.top <= piece.top + 1e-8 : actual.bottom >= piece.bottom - 1e-8)), JSON.stringify({width,spacing,equalMeasures,piece,core:row.core,similar:row.spacingPieces.filter(actual=>Math.abs(actual.left-piece.left)<1e-6).slice(0,7)})).toBe(true)
    })
  }
})

it('defers section displacement to the original row preparation', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\n===A\nN: {text=继续}1 2 3 4 |||').score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false,measure,preparation)
  const line = planStaffLines(doc,600,false,measure,1.2,minimum)[0]!
  expect(staffDirectionProof(line,600,1.2,false,preparation,measure)).toBeUndefined()
})

it('retains visible lyric bottoms as proof witnesses without adding upper lyric constraints', () => {
  const doc = projectStaffDocument(analyzeM3N('{3/4}\nN: 1 2 3 | 4 5 6 |||\nL: 春风吹过山川').score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false,measure,preparation)
  const line = planStaffLines(doc,600,false,measure,1.2,minimum)[0]!
  const block = staffDirectionProof(line,600,1.2,false,preparation,measure)!
  const lower = block.lowerBoundGeometry!
  const lyricWitnesses = lower.bottomInk.filter(piece => !lower.topInk.includes(piece))
  expect(lyricWitnesses.length).toBeGreaterThan(0)
  expect(lyricWitnesses.every(piece => piece.top > block.core!.bottom)).toBe(true)
})
