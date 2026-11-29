import { analyzeM3N } from '@m3n/notation'
import { scoreLayoutConfig, scoreNavigationGlyphHeight } from '@m3n/numbered-notation/layout'
import { expect, it } from 'vitest'
import { findAll, SvgGeometry, textMeasurer, xml } from './layout-svg.js'
import { planStaffLines } from './line-layout.js'
import { projectStaffDocument } from './staff-document.js'
import { staffNavigationGlyph } from './staff-music-font.js'
import { engraveStaffSystems } from './staff-system.js'

it.each([528, 640, 720])('anchors navigation to the correct end of its measure at %spx', width => {
  const source = '{4/4}\nN: 1 2 3 4 | {segno}0 2 3 4 | 1 2 3 4 {tocoda} |\n---\nN: 1 2 3 4 {ds} ||\n---\nN: {coda}0 2 3 4 |||'
  const document = projectStaffDocument(analyzeM3N(source).score)
  const measure = textMeasurer()
  const lines = planStaffLines(document, width, false, measure, .25)
  const systems = engraveStaffSystems(document, lines, width, measure, .25, true)
  const checked: string[] = []
  for (const system of systems) {
    const geometry = new SvgGeometry(system.node, measure)
    for (const member of document.measures) for (const nav of member.source.navigation ?? []) {
      const node = findAll(system.node, node => node.attributes.id === member.id)[0]
      if (!node) continue
      const mark = findAll(node, node => node.attributes.class === 'repeatMark')[0]!
      const rules = findAll(node, node => node.attributes.class === 'staff-line')
      const left = Math.min(...rules.map(rule => geometry.ink(rule).left))
      const right = Math.max(...rules.map(rule => geometry.ink(rule).right))
      const ink = geometry.ink(mark)
      if (nav === 'segno' || nav === 'coda') expect(ink.left).toBeLessThan((left + right) / 2)
      else {
        const label = findAll(mark, node => node.tagName === 'text')[0]!
        expect(Math.abs(Number(label.attributes.x) - (right - scoreLayoutConfig.staff.engine.navigationBarInset))).toBeLessThan(1)
      }
      checked.push(nav)
    }
  }
  expect(checked.sort()).toEqual(['coda', 'ds', 'segno', 'tocoda'])
})

it.each(['segno', 'coda'] as const)('normalizes %s ink height independently of staff music em', name => {
  const node = staffNavigationGlyph(name, 30, -10)
  const pieces = node.numericInk!
  const height = Math.max(...pieces.map(p => p.bottom)) - Math.min(...pieces.map(p => p.top))
  expect(height * scoreLayoutConfig.staff.engine.scale).toBeCloseTo(scoreNavigationGlyphHeight())
  expect(Math.min(...pieces.map(p => p.left))).toBeGreaterThan(29)
})

it('uses dedicated Bravura dynamic glyphs and shared text sizes', () => {
  const document = projectStaffDocument(analyzeM3N('{4/4}\nN: {mf}{text=soft}1 2 3 4 |||').score)
  const measure = textMeasurer()
  const lines = planStaffLines(document, 640, false, measure, .25)
  const system = engraveStaffSystems(document, lines, 640, measure, .25, true)[0]!
  const dynamic = findAll(system.node, node => node.attributes.class === 'dynam')[0]!
  expect(xml(dynamic)).toContain('Bravura')
  expect(xml(dynamic)).not.toContain('>mf<')
  for (const key of ['title', 'subtitle', 'credit', 'text', 'annotation', 'navigation', 'fine', 'measureNumber', 'fingering'] as const)
    expect(scoreLayoutConfig.staff[key]).toBe(scoreLayoutConfig.numbered[key])
})
