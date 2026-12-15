import { CanvasTextMeasurer } from './native-measure.js'
import { prepareFontDesigns } from './font-design.js'
import { SCORE_MUSIC_FONT, SCORE_LATIN_FONT, SCORE_CJK_FONT } from './font-family.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { LATIN_FONTS, BRAVURA_FONTS, CJK_FONT } from './font-resources.js'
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

/** Prepare the embedded Latin and musical faces for all renderers. */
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

let readingFonts: { promise: Promise<void>; ready: boolean } | undefined

/** Both FontFace and the design measurer consume the same downloaded bytes. */
export async function prepareReadingFonts(url: string, onLoading?: () => void) {
  if (!readingFonts) {
    const entry = { promise: Promise.resolve(), ready: false }
    entry.promise = (async () => {
      const [response] = await Promise.all([fetch(url), import('@pdf-lib/fontkit')])
      if (!response.ok) throw new Error(`中文字体加载失败 (${response.status})`)
      const buffer = await response.arrayBuffer()
      const face = new FontFace(SCORE_CJK_FONT, buffer, { weight: String(CJK_FONT.weight) })
      const embedded = [...LATIN_FONTS, ...BRAVURA_FONTS].map(font => {
        const binary = atob(displayFontSources[font.file]!.split(',')[1]!)
        return { ...font, data: Uint8Array.from(binary, character => character.charCodeAt(0)) }
      })
      const context = document.createElement('canvas').getContext('2d')
      await Promise.all([
        face.load(),
        prepareFontDesigns([...embedded, { ...CJK_FONT, data: new Uint8Array(buffer) }], context ? new CanvasTextMeasurer(context) : undefined),
      ])
      document.fonts.add(face)
      entry.ready = true
    })().catch(error => { readingFonts = undefined; throw error })
    readingFonts = entry
  }
  if (!readingFonts.ready) onLoading?.()
  await readingFonts.promise
}
