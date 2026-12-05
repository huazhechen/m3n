// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { planStaffLines } from './line-layout.js'
import { engraveStaffSystems } from './staff-system.js'
import { findAll, hasClass, textMeasurer } from './layout-svg.js'
import { staffMusicSize } from './staff-music-font.js'
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

describe('staff alternate-ending connections', () => {
  it.each([false, true])('draws separate shared and house arcs, wrapped=%s', async wrapped => {
    const br = wrapped ? '{br}' : ''
    const a = analyzeM3N(`{2/4}\nN: {lg}1 2~ |\nL: 甲乙\n---V1\nN: ${br}2{/} 3 :||\nL: 丙\n---V2\nN: ${br}2{/} 4 |||\nL: 丁`)
    expect(a.diagnostics).toEqual([])
    const document = projectStaffDocument(a.score)
    const measureText = textMeasurer()
    const lines = planStaffLines(document, 760, false, measureText, .25)
    const systems = engraveStaffSystems(document, lines, 760, measureText, .25, false)
    for (const cls of ['tie', 'slur']) {
      const arcs = systems.flatMap(system => findAll(system.node, node => hasClass(node, cls)))
      expect(arcs).toHaveLength(wrapped ? 3 : 2)
      for (const arc of arcs) {
        const paths = findAll(arc, node => node.tagName === 'path')
        expect(paths).toHaveLength(1)
        expect(paths[0]!.attributes.d).not.toMatch(/NaN|Infinity/)
        expect(paths[0]!.attributes.d).toContain('C')
      }
      // Nested slurs are painted by span, not by written order: the
      // later house is the rightmost incoming arc in the final system.
      const coordinates = findAll(systems.at(-1)!.node, node => hasClass(node, cls))
        .map(arc => findAll(arc, node => node.tagName === 'path')[0]!.attributes.d!
          .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number))
        .sort((a, b) => b[0]! - a[0]!)[0]!
      // Tie ports attach inside the head; the slur ends at its center.
      const span = coordinates[8]! - coordinates[0]!
      expect(span).toBeGreaterThanOrEqual(staffMusicSize() * .2)
      expect(span).toBeLessThan(staffMusicSize() * .75)
    }
  })
})
