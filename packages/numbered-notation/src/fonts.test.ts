import { afterEach, expect, it, vi } from 'vitest'
import { SCORE_LATIN_FONT, SCORE_NUMBER_FONT } from './font-family.js'
import { prepareNumberedNotationFonts, registerScoreFontBundle, scoreCjkFont } from './fonts.js'
import { CJK_FONTS } from './font-resources.js'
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
  expect(faces.map(face => face.family).sort()).toEqual(['Barlow Semi Condensed', 'Bravura', 'Noto Sans SC'])
  expect(faces.find(face => face.family === SCORE_LATIN_FONT)?.weight).toBe('500')
  expect(add).toHaveBeenCalledTimes(3)
  expect(numberFontCss).toContain("font-family: 'Barlow Semi Condensed'")
  expect(numberFontCss).toContain('font-weight:500;')
})

it('includes generated header labels in every shared collection TTF', () => {
  for (const font of CJK_FONTS) {
    for (const char of new Set('演唱作词作曲编音域：→演奏顺序：')) {
      expect(font.characters, `${font.file}: ${char}`).toContain(char)
    }
  }
})

it('selects each explicit collection even when all its text is shared', () => {
  for (const scope of ['library', 'works', 'examples'] as const) {
    const font = scoreCjkFont('演唱123', scope)
    expect(font.file).toBe(`NotoSansSC-${scope}.ttf`)
    expect(font.url).toContain(font.file)
  }
  expect(CJK_FONTS.map(font => font.scope)).toEqual(['library', 'works', 'examples'])
  expect(() => scoreCjkFont('龘', 'library')).toThrow(/未覆盖/)
})

it('downloads each collection TTF once and reuses its bytes for export and later layout', async () => {
  vi.resetModules()
  const fonts = await import('./fonts.js')
  const fetchFont = vi.fn(async (_url: string) => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(12) }))
  vi.stubGlobal('fetch', fetchFont)
  vi.stubGlobal('document', { fonts: { add: vi.fn() } })
  vi.stubGlobal('FontFace', class { async load() { return this } })
  for (const scope of ['library', 'works', 'examples'] as const) {
    const document = { title: '演唱' }
    await fonts.prepareNumberedNotationFonts(document, { fontScope: scope })
    await fonts.prepareNumberedNotationFonts(document)
    const font = fonts.scoreCjkFont('演唱', scope)
    const [screenBytes, exportBytes] = await Promise.all([fonts.loadScoreFont(font), fonts.loadScoreFont(font)])
    expect(exportBytes).toBe(screenBytes)
    expect(fetchFont.mock.calls.filter(([url]) => String(url).endsWith(font.file))).toHaveLength(1)
  }
  expect(fetchFont).toHaveBeenCalledTimes(5)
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
