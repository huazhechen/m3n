import { describe, expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { layoutNativeScore } from './native-layout.js'
import { nativeArcGeometry } from './native-arc.js'
import { nativeStyle } from './native-style.js'

describe('numbered alternate-ending connections', () => {
  it.each([false, true])('clips shared slurs and ties at each house edge, wrapped=%s', wrapped => {
    const br = wrapped ? '{br}' : ''
    const a = analyzeM3N(`{2/4}\nN: {lg}1 2~ |\n---V1\nN: ${br}2{/} 3 :||\n---V2\nN: ${br}2{/} 4 |||`)
    expect(a.diagnostics).toEqual([])
    const layout = layoutNativeScore(a.score, { width: 760, paged: false })
    for (const kind of ['tie', 'slur']) {
      const relations = layout.relations.filter(r => r.kind === kind)
      expect(relations).toHaveLength(2)
      expect(relations.filter(r => r.openStart)).toHaveLength(1)
      expect(relations.filter(r => r.openEnd)).toHaveLength(0)
      for (const relation of relations) {
        for (const system of layout.systems.filter(s => s.relations.includes(relation))) {
          const measure = system.measures.find(m => m.columns.some(c => c.glyphs.includes(relation.last)))
          const arc = nativeArcGeometry(relation, system)
          if (relation.openStart) {
            expect(arc.left).toBeGreaterThanOrEqual(measure!.start - .01)
            expect(arc.right - arc.left).toBeGreaterThanOrEqual(nativeStyle.music * .5)
            expect(arc.right - arc.left).toBeLessThan(nativeStyle.music * .75)
            // The flatter tie still rises beyond its ribbon thickness.
            expect(arc.height).toBeGreaterThan(nativeStyle.music * (kind === 'tie' ? .07 : .09))
          }
          expect(arc.right).toBeLessThanOrEqual((measure ?? system.measures.at(-1)!).end + .01)
          expect(arc.right).toBeGreaterThan(arc.left)
          expect(Number.isFinite(arc.top)).toBe(true)
        }
      }
    }
  })
})
