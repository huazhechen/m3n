// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { layoutNativeScore } from './native-layout.js'
import { nativeSvgInk } from './native-ink.js'
import { nativeArcEntrySpan, nativeStyle } from './native-style.js'
import { DefaultTextMeasurer } from './native-measure.js'
import { renderNativePages } from './native-svg.js'
import { nativeVoiceConnectorSvg } from './native-voice-connector.js'

const textMeasurer = new DefaultTextMeasurer()
const source = '{title="双声部"}{4/4}\nN: ' + Array(12).fill('1ee 2 3 4 |').join(' ')
  + '\nL: ' + '春风又绿江南岸'.repeat(6)
  + '\nB: ' + Array(12).fill('[1dd 3d 5d:h]^ 5dd^ |').join(' ')

it.each([{ width: 320, paged: true }, { width: 800, paged: false }])('keeps complete brackets inside the measured music and prefix at width $width, paged=$paged', ({ width, paged }) => {
  const document = parseM3NDocument(source)
  const layout = layoutNativeScore(document,{width,paged,textMeasurer})
  expect(layout.projection.glyphs.some(glyph => glyph.lane === 'bass' && glyph.pitches.length === 3)).toBe(true)
  for (const system of layout.systems) {
    for (const measure of system.measures) {
      const glyphs = measure.columns.flatMap(column => column.glyphs)
      for (const bass of glyphs.filter(glyph => glyph.lane === 'bass'))
        expect(glyphs.find(glyph => glyph.lane === 'melody' && glyph.time === bass.time)?.x).toBe(bass.x)
    }
    const svg = nativeVoiceConnectorSvg(system,layout.margin,textMeasurer)
    const ink = nativeSvgInk(svg,textMeasurer)
    const melody = system.lanes.find(lane => lane.id === 'melody')!
    const bass = system.lanes.find(lane => lane.id === 'bass')!
    expect(ink.top).toBeCloseTo(melody.y-melody.top,3)
    expect(ink.bottom).toBeCloseTo(bass.y+bass.bodyBottom!,3)
    expect(ink.top).toBeGreaterThanOrEqual(system.top-.001)
    expect(ink.bottom).toBeLessThanOrEqual(system.bottom+.001)
    expect(ink.left).toBeGreaterThan(layout.margin)
    expect(ink.right).toBeLessThan(layout.margin+nativeStyle.music)
    const root = new DOMParser().parseFromString(svg,'text/html')
    expect(root.querySelectorAll('text[font-family="Bravura"]')).toHaveLength(2)
    expect(root.querySelector('rect')).not.toBeNull()
    expect(root.querySelector('line')).not.toBeNull()
  }
  const root = new DOMParser().parseFromString(renderNativePages(layout).join(''),'text/html')
  expect(root.querySelectorAll('[data-m3n-role="voice-connector"]')).toHaveLength(layout.systems.length)
})

it('omits the bracket and joining rule when the bass is hidden', () => {
  const layout = layoutNativeScore(parseM3NDocument(source),{width:600,paged:false,textMeasurer,includeBass:false})
  expect(layout.systems.every(system => nativeVoiceConnectorSvg(system,layout.margin,textMeasurer)==='')).toBe(true)
  expect(renderNativePages(layout).join('')).not.toContain('data-m3n-role="voice-connector"')
})

it('reuses cached sounding-body geometry without changing connector endpoints', () => {
  const score = parseM3NDocument(source)
  const layout = layoutNativeScore(score, { width: 600, paged: false, textMeasurer })
  for (const system of layout.systems) {
    const cached = nativeVoiceConnectorSvg(system, layout.margin, textMeasurer)
    const glyphs = system.measures.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
    const saved = glyphs.map(glyph => glyph.coreInk)
    for (const glyph of glyphs) delete glyph.coreInk
    try { expect(nativeVoiceConnectorSvg(system, layout.margin, textMeasurer)).toBe(cached) }
    finally { glyphs.forEach((glyph, index) => { glyph.coreInk = saved[index] }) }
  }
})

it.each([
  ['a high grace group', '1{ac(2e3e)}'],
  ['an accidental grace', '1{ac(4#d)}'],
  ['an outer dynamic', '{fff}1'],
])('keeps connector endpoints on the sounding music when adding %s', (_name, first) => {
  const bounds = (start: string) => {
    const document = parseM3NDocument(`{4/4}\nN: ${start} 2 3 4 |||\nB: 1d 2d 3d 4d |`)
    const layout = layoutNativeScore(document, { width: 800, paged: false, textMeasurer })
    const system = layout.systems[0]!
    const ink = nativeSvgInk(nativeVoiceConnectorSvg(system, layout.margin, textMeasurer), textMeasurer)
    return { top: ink.top - system.lanes.find(lane => lane.id === 'melody')!.y,
      bottom: ink.bottom - system.lanes.find(lane => lane.id === 'bass')!.y }
  }
  const plain = bounds('1'), decorated = bounds(first)
  expect(decorated.top).toBeCloseTo(plain.top, 5)
  expect(decorated.bottom).toBeCloseTo(plain.bottom, 5)
})

it.each([false, true].flatMap(paged => [false, true].map(fixedDo => ({ paged, fixedDo }))))(
  'keeps incoming ties and slurs beyond the voice bracket (paged=$paged, fixedDo=$fixedDo)',
  ({ paged, fixedDo }) => {
    const score = parseM3NDocument('{key=G}{2/4}\nN: 1 3~ | {br}3 4 |||\nB: 1d {lg}2d | 3d{/} 4d |')
    const layout = layoutNativeScore(score, { width: 540, pageMargin: 2, paged, fixedDo, textMeasurer })
    const second = layout.systems[1]!
    const bracket = nativeSvgInk(nativeVoiceConnectorSvg(second, layout.margin, textMeasurer), textMeasurer)
    for (const kind of ['tie', 'slur']) {
      const relation = layout.relations.find(item => item.kind === kind)!
      const arc = second.relationLayout!.get(relation)!.ink
      expect(arc.left).toBeGreaterThan(bracket.right)
      expect(arc.right).toBeCloseTo(relation.last.x, 3)
      expect(arc.right - arc.left).toBeGreaterThanOrEqual(nativeArcEntrySpan() - .001)
    }
  },
)
