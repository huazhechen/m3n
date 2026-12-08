import { afterEach, expect, it, vi } from 'vitest'
import { SCORE_LATIN_FONT, SCORE_NUMBER_FONT } from './font-family.js'
import { prepareNumberedNotationFonts, registerScoreFontBundle } from './fonts.js'
import { numberFontCss } from './number-font-css.js'
import { readFileSync } from 'node:fs'
vi.mock('./font-design.js', () => ({ prepareFontDesigns: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it('shares the original Medium face between score numbers and Latin text', async () => {
  const root = new URL('../../../packages/numbered-notation/src/font-assets/', import.meta.url)
  const resources = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8')).fonts
  registerScoreFontBundle(resources.map((font: { file: string; characters: string }) => ({ ...font, url: '', data: new Uint8Array(readFileSync(new URL(font.file, root))) })))
  const faces: { family: string; weight?: string }[] = []
  const add = vi.fn()
  vi.stubGlobal('document', { fonts: { add } })
  vi.stubGlobal('FontFace', class {
    constructor(family: string, _source: unknown, descriptors: FontFaceDescriptors) {
      faces.push({ family, weight: descriptors.weight })
    }
    async load() { return this }
  })

  await Promise.all([prepareNumberedNotationFonts('123'), prepareNumberedNotationFonts('123')])

  expect(SCORE_NUMBER_FONT).toBe(SCORE_LATIN_FONT)
  expect(SCORE_NUMBER_FONT).toBe('Barlow Semi Condensed')
  expect(faces.map(face => face.family).sort()).toEqual(['Barlow Semi Condensed', 'Bravura'])
  expect(faces.find(face => face.family === SCORE_LATIN_FONT)?.weight).toBe('500')
  expect(add).toHaveBeenCalledTimes(2)
  expect(numberFontCss).toContain("font-family: 'Barlow Semi Condensed'")
  expect(numberFontCss).toContain('font-weight:500;')
})

it('reports pending fonts but skips loading feedback after preparation has finished', async () => {
  vi.resetModules()
  const { prepareNumberedNotationFonts } = await import('./fonts.js')
  const releases: (() => void)[] = []
  const add = vi.fn()
  vi.stubGlobal('document', { fonts: { add } })
  vi.stubGlobal('FontFace', class {
    load() { return new Promise<void>(resolve => releases.push(resolve)) }
  })
  const first = vi.fn(), concurrent = vi.fn(), cached = vi.fn()
  const pending = prepareNumberedNotationFonts(undefined, { systemCjk: true, onLoading: first })
  const shared = prepareNumberedNotationFonts('另一首', { systemCjk: true, onLoading: concurrent })
  expect(first).toHaveBeenCalledOnce()
  expect(concurrent).toHaveBeenCalledOnce()
  expect(releases).toHaveLength(2)
  releases.forEach(resolve => resolve())
  await Promise.all([pending, shared])
  await prepareNumberedNotationFonts('新乐谱', { systemCjk: true, onLoading: cached })
  expect(cached).not.toHaveBeenCalled()
  expect(add).toHaveBeenCalledTimes(2)
})

it('retries failed preparation and only marks successful fonts as ready', async () => {
  vi.resetModules()
  const { prepareNumberedNotationFonts } = await import('./fonts.js')
  vi.stubGlobal('document', { fonts: { add: vi.fn() } })
  const load = vi.fn().mockRejectedValueOnce(new Error('font unavailable')).mockResolvedValue(undefined)
  vi.stubGlobal('FontFace', class { load = load })
  const onLoading = vi.fn()
  await expect(prepareNumberedNotationFonts(undefined, { systemCjk: true, onLoading })).rejects.toThrow('font unavailable')
  await prepareNumberedNotationFonts(undefined, { systemCjk: true, onLoading })
  expect(onLoading).toHaveBeenCalledTimes(2)
  await prepareNumberedNotationFonts(undefined, { systemCjk: true, onLoading })
  expect(onLoading).toHaveBeenCalledTimes(2)
  expect(load).toHaveBeenCalledTimes(3)
})
