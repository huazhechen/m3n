// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { layoutNativeScore } from './native-layout.js'
import { renderNativePages } from './native-svg.js'
import { DefaultTextMeasurer } from './native-measure.js'

it.each([320, 800].flatMap(width => [false, true].map(paged => ({width, paged}))))(
  'keeps measured layout and emits a stable viewport at $width, paged=$paged', options => {
    const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||'), options)
    const heights = layout.pages.map(page => page.height)
    const positions = layout.projection.glyphs.map(glyph => [glyph.x, glyph.y])
    for (const [index, svg] of renderNativePages(layout).entries()) {
      const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
      const height = Number(root.getAttribute('height'))
      const viewBox = root.getAttribute('viewBox')!.split(' ').map(Number)
      expect(height).toBe(options.paged ? heights[index]! : Math.ceil(heights[index]!))
      expect(viewBox[3]).toBe(height)
      expect(height).toBeGreaterThanOrEqual(heights[index]! - .000000501)
      expect(height - heights[index]!).toBeLessThan(1)
    }
    expect(layout.pages.map(page => page.height)).toEqual(heights)
    expect(layout.projection.glyphs.map(glyph => [glyph.x, glyph.y])).toEqual(positions)
  })

it('keeps final system-font lyrics inside a tight continuous SVG viewport', () => {
  const systemFont = new DefaultTextMeasurer()
  const textMeasurer = { measureText: (text: string, style: Parameters<typeof systemFont.measureText>[1]) =>
    ({ ...systemFont.measureText(text, style), inkBottom: style.fontSize }) }
  const score = parseM3NDocument('{4/4}\nN: 1 2 3 4 |||\nL: 春风吹过')
  const layout = layoutNativeScore(score, { width: 640, paged: false, pageMargin: 0, systemCjk: true, textMeasurer })
  const root = new DOMParser().parseFromString(renderNativePages(layout)[0]!, 'image/svg+xml').documentElement
  const last = [...root.querySelectorAll('text[data-m3n-role="lyric"]')].at(-1)!
  expect(last.textContent).toBe('过')
  const baseline = Number(last.getAttribute('y'))
  const size = Number(last.getAttribute('font-size'))
  const bottom = baseline + size * .2
  expect(Number(root.getAttribute('height')) - bottom).toBeGreaterThanOrEqual(1.99)
})
