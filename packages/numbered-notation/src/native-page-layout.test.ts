import { parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { layoutNativeScore } from './native-layout.js'
import { nativeLayoutQuality } from './native-quality.js'
import { renderNativePages } from './native-svg.js'

it('keeps exact pages, partitions, quality and SVG when reusing measured row envelopes', () => {
  for (const width of [642, 720]) {
    const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(24) + '\nL: ' + '春 天 花 开 '.repeat(24)
    const document = parseM3NDocument(source)
    const options = { width, pageMargin: 0, paged: true, pageConstrainedBreaks: true }
    const cached = layoutNativeScore(document, options)
    const uncached = layoutNativeScore(document, { ...options, cachePageLineGeometry: false })
    expect(cached.pages.length).toBe(uncached.pages.length)
    expect(nativeLayoutQuality(cached)).toEqual(nativeLayoutQuality(uncached))
    expect(renderNativePages(cached)).toEqual(renderNativePages(uncached))
  }
})
