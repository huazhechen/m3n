import { parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { nativeBarPieces, nativeLaneBarPositions } from './native-bars.js'
import { nativeRibbonRange } from './native-curve.js'
import { layoutNativeScore } from './native-layout.js'
import { DefaultTextMeasurer } from './native-measure.js'
import { nativeStyle } from './native-style.js'

it.each([528, 600, 648, 768])('keeps cross-bar slurs clear of painted bars at %spx', width => {
  const measurer = new DefaultTextMeasurer()
  const source = '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e{/} | {lg}1 2 3 4 | 5 6 7 1e{/} |||'
  const layout = layoutNativeScore(parseM3NDocument(source), {width,paged:true,textMeasurer:measurer})
  let count = 0
  for (const system of layout.systems) for (const [relation, placed] of system.relationLayout ?? []) {
    if (!placed.arc) continue
    for (let index=0; index<system.measures.length; index++)
      for (const bar of nativeLaneBarPositions(system.measures,index,relation.first.lane))
        for (const piece of nativeBarPieces(bar.kind,bar.x,0,measurer)) {
          const range = nativeRibbonRange(placed.arc,piece.left,piece.right)
          if (!range) continue
          expect(piece.top - range.bottom).toBeGreaterThanOrEqual(nativeStyle.music / 12 - 1e-6)
          count++
        }
  }
  expect(count).toBeGreaterThan(0)
})
