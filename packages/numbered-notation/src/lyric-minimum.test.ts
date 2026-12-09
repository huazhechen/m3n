import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { projectNativeScore } from './native-model.js'
import { measureNativeHorizontal, nativeHorizontalSpacing, placeNativeHorizontal } from './native-horizontal.js'
import { nativeLyricInk } from './native-lyrics.js'
import type { TextMeasurer } from './native-measure.js'
import { layoutNativeScore } from './native-layout.js'
import { scoreReadingLayout } from './layout/policy.js'

const measurer: TextMeasurer = { measureText(text, style) {
  const w = text.length * style.fontSize
  return { w, h: style.fontSize, baseline: style.fontSize * .8, inkLeft: 0, inkRight: w, inkTop: 0, inkBottom: style.fontSize }
} }
const source = '{4/4}\nN: 1 0 2 3 | 4 0 5 6 |||\nL1: Morning evening sunshine moonlight morning evening\nL2: (Morning) (evening) (sunshine) (moonlight) (morning) (evening)'

it.each([false, true])('reserves the reader lyric floor across rests, bars and verses, compact=%s', compact => {
  const policy = scoreReadingLayout(compact)
  const projection = projectNativeScore(parseM3NDocument(source), { textMeasurer: measurer })
  // Final engraving uses canonical tight music spacing, independently of the
  // tier that proposed the partition. The lyric floor remains a hard limit.
  const options = { minimumNoteGap: 8, minimumLyricGap: policy.minimumLyricGap }
  measureNativeHorizontal(projection.measures, options)
  const width = nativeHorizontalSpacing(projection.measures, options).minimumWidth
  placeNativeHorizontal(projection.measures, options, 0, width)
  for (const row of [0, 1]) {
    const glyphs = projection.glyphs.filter(g => g.lyrics.has(row))
    const gaps = glyphs.slice(1).map((g, index) => {
      const prior = glyphs[index]!
      return g.x + nativeLyricInk(g.lyrics.get(row)!, measurer).left
        - prior.x - nativeLyricInk(prior.lyrics.get(row)!, measurer).right
    })
    expect(gaps.every(gap => gap >= policy.minimumLyricGap - 1e-7)).toBe(true)
  }
})

it.each([false, true])('retains the lyric floor when a partition is completed, compact=%s', compact => {
  const policy = scoreReadingLayout(compact)
  const score = parseM3NDocument('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: 春风花开春风花开')
  const layout = layoutNativeScore(score, { width: 640, pageMargin: 0, paged: true, textMeasurer: measurer,
    lineBreakMinimumNoteGap: policy.noteGaps.numbered, minimumLyricGap: policy.minimumLyricGap })
  expect(layout.options.minimumNoteGap).toBe(8)
  expect(layout.options.minimumLyricGap).toBe(compact ? 2 : 4)
})
