import { readFileSync } from 'node:fs'
import fontkit from '@pdf-lib/fontkit'

const music = fontkit.create(readFileSync(new URL('../packages/numbered-notation/src/font-assets/Bravura.ttf', import.meta.url)))
export function testTextMetrics(text, font) {
  const size = Number(String(font).match(/([\d.]+)px/)?.[1] || 10)
  if (String(font).includes('Bravura') && [...text].every(char => music.hasGlyphForCodePoint(char.codePointAt(0)))) {
    return { width: music.layout(text).positions.reduce((sum, position) => sum + position.xAdvance, 0) / music.unitsPerEm * size }
  }
  return { width: [...text].length * 8 }
}
