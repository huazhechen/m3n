// @vitest-environment jsdom
import { analyzeM3N } from '@m3n/notation'
import { expect, it, vi } from 'vitest'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { findAll, hasClass, SvgGeometry, textMeasurer } from './layout-svg.js'
import { planStaffLines } from './line-layout.js'
import { projectStaffDocument } from './staff-document.js'
import { engraveStaffSystems } from './staff-system.js'

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

it.each([false, true])('includes inline signatures and excludes row-opening signatures (new system: %s)', broken => {
  const score = analyzeM3N(`{key=C}{2/4}\nN: ||: 1 2 |\n---V1\nN: ${broken ? '{br}' : ''}{key=Eb}{3/4}3 4 5 :||\n---V2\nN: {key=G}{2/4}5 6 |||`).score
  const document = projectStaffDocument(score), measure = textMeasurer(), width = 720
  const lines = planStaffLines(document, width, false, measure, .25)
  const systems = engraveStaffSystems(document, lines, width, measure, .25, false)
  let checked = 0
  for (const system of systems) {
    const geometry = new SvgGeometry(system.node, measure)
    for (const bracket of findAll(system.node, node => hasClass(node, 'voltaBracket'))) {
      const roof = findAll(bracket, node => node.tagName === 'path' && node.attributes.d!.includes(' H'))[0]!
      const roofInk = geometry.ink(roof)
      // Row headers stay outside; inline changes belong to the ending.
      const endingIndex = bracket.attributes.class!.includes('id-m3n-ending-1') ? 1 : 2
      const measureNode = findAll(system.node, node => node.attributes.id === document.measures[endingIndex]!.id)[0]!
      const signature = findAll(measureNode, node => hasClass(node, 'staff-signature'))[0]!
      const clef = findAll(signature, node => hasClass(node, 'staff-clef'))[0]
      if (clef) expect(roofInk.left).toBeGreaterThan(geometry.ink(clef).right)
      const glyphs = signature.children.filter((child): child is typeof signature => typeof child !== 'string' && !hasClass(child, 'staff-clef'))
      expect(glyphs.length).toBeGreaterThan(0)
      for (const glyph of glyphs) {
        const ink = geometry.ink(glyph)
        const opensSystem = lines[systems.indexOf(system)]!.measures[0]!.measure.id === document.measures[endingIndex]!.id
        if (opensSystem) expect(roofInk.left).toBeGreaterThan(ink.right)
        else {
          expect(roofInk.left).toBeLessThanOrEqual(ink.left + .001)
          expect(roofInk.right).toBeGreaterThanOrEqual(ink.right - .001)
        }
      }
      checked++
    }
  }
  expect(checked).toBe(2)
})

it('excludes a repeated row key signature when an ending continues across systems', () => {
  const document = projectStaffDocument(analyzeM3N('{key=Eb}{2/4}\nN: ||: 1 2 |\n---V1\nN: 3 4 | {br}5 6 :||\n---V2\nN: 6 7 |||').score)
  const measure = textMeasurer(), width = 720
  const systems = engraveStaffSystems(document, planStaffLines(document, width, false, measure, .25), width, measure, .25, false)
  const continuation = systems.flatMap(system => findAll(system.node, node => hasClass(node, 'id-m3n-ending-1'))
    .filter(bracket => !findAll(bracket, node => hasClass(node, 'm3n-ending-start-hook')).length)
    .map(bracket => ({ system, bracket })))
  expect(continuation).toHaveLength(1)
  const { system, bracket } = continuation[0]!
  const geometry = new SvgGeometry(system.node, measure)
  const roof = findAll(bracket, node => node.tagName === 'path' && node.attributes.d!.includes(' H'))[0]!
  const signature = findAll(system.node, node => hasClass(node, 'staff-signature'))[0]!
  for (const glyph of signature.children) {
    if (typeof glyph === 'string' || hasClass(glyph, 'staff-clef')) continue
    expect(geometry.ink(roof).left).toBeGreaterThan(geometry.ink(glyph).right)
  }
})

it('starts each repeated ending number anew in independent repeat groups', () => {
  const score = analyzeM3N("{2/4}\nN: ||: 1 2 |\n---V1\nN: 3 4 :||\n---V2\nN: 5 6 |\n---\nN: ||: 2 3 |\n---V1\nN: 4 5 :||\n---V2\nN: 6 7 |||").score
  const document = projectStaffDocument(score), measure = textMeasurer()
  for (const width of [480, 640, 720]) {
    const lines = planStaffLines(document, width, false, measure, 0.25)
    const systems = engraveStaffSystems(document, lines, width, measure, 0.25, false)
    const brackets = systems.flatMap(system => findAll(system.node, node => hasClass(node, 'voltaBracket')))
    for (let index = 1; index <= 4; index++) {
      const range = brackets.filter(node => hasClass(node, `id-m3n-ending-${index}`))
      expect(range.length).toBeGreaterThan(0)
      expect(range.flatMap(node => findAll(node, child => hasClass(child, 'm3n-ending-start-hook')))).toHaveLength(1)
      expect(range.flatMap(node => findAll(node, child => child.tagName === 'text')).map(node => node.children.join('')).join(''))
        .toBe(`${index % 2 ? 1 : 2}.`)
    }
  }
})

it.each([6, 7.5, 9])('keeps ending label ink at least 1px below the roof at staff spacing %s', space => {
  const style = scoreLayoutConfig.staff, previous = style.space
  try {
    style.space = space
    const document = projectStaffDocument(analyzeM3N('{2/4}\nN: ||: 1 2 |\n---V1\nN: 3 4 :||\n---V2\nN: 5 6 |||').score)
    const measure = textMeasurer(), width = 640
    const systems = engraveStaffSystems(document, planStaffLines(document, width, false, measure, .25), width, measure, .25, false)
    let checked = 0
    for (const system of systems) {
      const geometry = new SvgGeometry(system.node, measure)
      for (const bracket of findAll(system.node, node => hasClass(node, 'voltaBracket'))) {
        const label = findAll(bracket, node => node.tagName === 'text' && node.children.join('') !== '')[0]
        if (!label) continue
        const roof = findAll(bracket, node => node.tagName === 'path' && node.attributes.d!.includes(' H'))[0]!
        const gap = (geometry.ink(label).top - geometry.ink(roof).bottom) * style.engine.scale
        expect(gap).toBeGreaterThanOrEqual(scoreLayoutConfig.page.symbolInnerGap - .001)
        checked++
      }
    }
    expect(checked).toBe(2)
  } finally { style.space = previous }
})
