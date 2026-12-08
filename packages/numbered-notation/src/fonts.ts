import { SCORE_MUSIC_FONT, SCORE_LATIN_FONT } from './font-family.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { LATIN_FONTS, BRAVURA_FONTS } from './font-resources.js'
import { displayFontSources } from './display-font-data.js'

export type ScoreFontScope = 'library' | 'works' | 'examples'
export type ScoreFontResource = { scope?: ScoreFontScope; file: string; url: string; characters: string; weight?: number; style?: string; fontIndex?: number }
const buffers = new Map<string, Promise<Uint8Array>>()
const installed = new Map<string, Promise<void>>()
const preparations = new Map<string, { promise: Promise<void>; ready: boolean }>()

/** Seed the archived fonts used for design measurement. */
export function registerScoreFontBundle(fonts: readonly (ScoreFontResource & { data: Uint8Array })[]): void {
  for (const font of fonts) {
    buffers.set(font.file, Promise.resolve(font.data))
  }
}
/** Includes metadata and lyric visits; Map values are part of ScoreDocument. */
export function scoreFontText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Map) return [...value.values()].map(scoreFontText).join('')
  if (Array.isArray(value)) return value.map(scoreFontText).join('')
  if (value && typeof value === 'object') return Object.values(value).map(scoreFontText).join('')
  return ''
}

export function loadScoreFont(font: ScoreFontResource): Promise<Uint8Array> {
  let request = buffers.get(font.file)
  if (!request) {
    request = (async () => {
      const response = await fetch(font.url)
      if (!response.ok) throw new Error('乐谱字体加载失败，请重试。')
      return new Uint8Array(await response.arrayBuffer())
    })().catch(error => { buffers.delete(font.file); throw error })
    buffers.set(font.file, request)
  }
  return request
}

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

function install(font: ScoreFontResource, family: string) {
  const key = `${font.file}:${family}`
  let promise = installed.get(key)
  if (!promise) {
    promise = (async () => {
      const embedded = displayFontSources[font.file]
      const source = embedded ? `url("${embedded}")` : Uint8Array.from(await loadScoreFont(font))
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
export async function prepareNumberedNotationFonts(_value?: unknown, options: { systemCjk?: boolean; fontScope?: ScoreFontScope; onLoading?: () => void } = {}): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return
  const key = 'system'
  let preparation = preparations.get(key)
  if (!preparation) {
    const entry = { ready: false, promise: Promise.resolve() }
    entry.promise = (async () => {
      await Promise.all([
        ...LATIN_FONTS.map(font => install(font, SCORE_LATIN_FONT)),
        install(BRAVURA_FONTS[0], SCORE_MUSIC_FONT),
      ])
      entry.ready = true
    })().catch(error => { preparations.delete(key); throw error })
    preparations.set(key, entry)
    preparation = entry
  }
  if (!preparation.ready) options.onLoading?.()
  await preparation.promise
}
