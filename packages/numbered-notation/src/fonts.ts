import { SCORE_MUSIC_FONT, SCORE_LATIN_FONT } from './font-family.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { LATIN_FONTS, BRAVURA_FONTS } from './font-resources.js'
import { displayFontSources } from './display-font-data.js'

type DisplayFontResource = { file: string; characters: string; weight?: number; style?: string }
const installed = new Map<string, Promise<void>>()
let preparation: { promise: Promise<void>; ready: boolean } | undefined

function unicodeRange(text: string) {
  const codes = [...new Set([...text].map(c => c.codePointAt(0)!))].sort((a, b) => a - b)
  const ranges: string[] = []
  for (let i = 0; i < codes.length; i++) {
    const start = codes[i]!
    let end = start
    while (codes[i + 1] === end + 1) { end++; i++ }
    ranges.push(`U+${start.toString(16)}${end > start ? `-${end.toString(16)}` : ''}`)
  }
  return ranges.join(',')
}

function install(font: DisplayFontResource, family: string) {
  const key = `${font.file}:${family}`
  let promise = installed.get(key)
  if (!promise) {
    promise = (async () => {
      const source = `url("${displayFontSources[font.file]}")`
      const face = new FontFace(family, source, {
        weight: String(font.weight ?? scoreLayoutConfig.fonts.regularWeight), style: font.style ?? 'normal', unicodeRange: unicodeRange(font.characters),
      })
      await face.load()
      document.fonts.add(face)
    })().catch(error => { installed.delete(key); throw error })
    installed.set(key, promise)
  }
  return promise
}

/** Prepare the shared Latin and musical faces before measuring system text. */
export async function prepareNumberedNotationFonts(onLoading?: () => void): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return
  if (!preparation) {
    const entry = { ready: false, promise: Promise.resolve() }
    entry.promise = (async () => {
      await Promise.all([
        ...LATIN_FONTS.map(font => install(font, SCORE_LATIN_FONT)),
        install(BRAVURA_FONTS[0], SCORE_MUSIC_FONT),
      ])
      entry.ready = true
    })().catch(error => { preparation = undefined; throw error })
    preparation = entry
  }
  if (!preparation.ready) onLoading?.()
  await preparation.promise
}
