import { afterEach, expect, it, vi } from 'vitest'
import { SCORE_LATIN_FONT, SCORE_NUMBER_FONT } from './font-family.js'
import { prepareNumberedNotationFonts } from './fonts.js'
import { numberFontCss } from './number-font-css.js'
vi.mock('./font-design.js', () => ({ prepareFontDesigns: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

it('shares the original Medium face between score numbers and Latin text', async () => {
  const faces: { family: string; weight?: string }[] = []
  const add = vi.fn()
  vi.stubGlobal('document', { fonts: { add } })
  vi.stubGlobal('FontFace', class {
    constructor(family: string, _source: unknown, descriptors: FontFaceDescriptors) {
      faces.push({ family, weight: descriptors.weight })
    }
    async load() { return this }
  })

  await Promise.all([prepareNumberedNotationFonts(), prepareNumberedNotationFonts()])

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
  const pending = prepareNumberedNotationFonts(first)
  const shared = prepareNumberedNotationFonts(concurrent)
  expect(first).toHaveBeenCalledOnce()
  expect(concurrent).toHaveBeenCalledOnce()
  expect(releases).toHaveLength(2)
  releases.forEach(resolve => resolve())
  await Promise.all([pending, shared])
  await prepareNumberedNotationFonts(cached)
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
  await expect(prepareNumberedNotationFonts(onLoading)).rejects.toThrow('font unavailable')
  await prepareNumberedNotationFonts(onLoading)
  expect(onLoading).toHaveBeenCalledTimes(2)
  await prepareNumberedNotationFonts(onLoading)
  expect(onLoading).toHaveBeenCalledTimes(2)
  expect(load).toHaveBeenCalledTimes(3)
})

it('shares a single subset download and retries a failed response', async () => {
  vi.resetModules()
  const { prepareReadingFonts } = await import('./fonts.js')
  const { prepareFontDesigns } = await import('./font-design.js')
  const add = vi.fn()
  const bytes = new Uint8Array([1, 2, 3])
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(bytes))
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('document', { fonts: { add }, createElement: () => ({ getContext: () => null }) })
  vi.stubGlobal('FontFace', class {
    constructor(family: string, source: ArrayBuffer) { Object.assign(this, { family, source }) }
    async load() { return this }
  })
  const load = () => prepareReadingFonts('/score/assets/subset.woff2')
  await expect(load()).rejects.toThrow('503')
  await Promise.all([load(), load()])
  await load()
  expect(request).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenCalledOnce()
  const face = add.mock.calls[0]![0]
  expect(face.family).toBe('Noto Sans SC')
  expect(new Uint8Array(face.source)).toEqual(bytes)
  expect(vi.mocked(prepareFontDesigns).mock.calls.at(-1)![0].at(-1)!.data.buffer).toBe(face.source)
})
