// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { cachedScoreWidth } from './score-width-cache'

const score = () => analyzeM3N('{4/4}\nN: 1 2 3 4 |||').score
const settings = { paged: true, fontScope: 'library' as const }
const storageKey = 'm3n:optimal-widths:v1'

beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => entries.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { entries.set(key, value) }),
  })
  vi.stubGlobal('crypto', webcrypto)
  vi.stubEnv('PROD', true)
  vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'code-and-fonts-a')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('persistent optimal widths', () => {
  it('reuses a completed search for a newly parsed document after module reload', async () => {
    const search = vi.fn(async () => 600)
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    vi.resetModules()
    const { cachedScoreWidth: reopened } = await import('./score-width-cache')
    expect(await reopened(score(), settings, 'numbered', search)).toBe(600)
    expect(search).toHaveBeenCalledOnce()
  })

  it('retains distinct widths for both notations and fixed-do', async () => {
    const search = vi.fn().mockResolvedValueOnce(600).mockResolvedValueOnce(624).mockResolvedValueOnce(648)
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    expect(await cachedScoreWidth(score(), settings, 'staff', search)).toBe(624)
    expect(await cachedScoreWidth(score(), { ...settings, fixedDo: true }, 'numbered', search)).toBe(648)
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    expect(await cachedScoreWidth(score(), settings, 'staff', search)).toBe(624)
    expect(search).toHaveBeenCalledTimes(3)
  })

  it('invalidates all widths when code, fonts or layout fingerprint changes', async () => {
    const search = vi.fn().mockResolvedValueOnce(600).mockResolvedValueOnce(624)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'code-and-fonts-b')
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(624)
    expect(search).toHaveBeenCalledTimes(2)
    expect(JSON.parse(localStorage.getItem(storageKey)!).version).toBe('code-and-fonts-b')
  })

  it('includes note data inside the parts Map in the document digest', async () => {
    const search = vi.fn().mockResolvedValueOnce(600).mockResolvedValueOnce(624)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    const changed = analyzeM3N('{4/4}\nN: 1e 2 3 4 |||').score
    expect(await cachedScoreWidth(changed, settings, 'numbered', search)).toBe(624)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it.each([{ transpose: 2 }, { tempoScale: 1.2 }, { includeBass: false }, { pageMargin: 12 }, { coreGap: 25 }, { fontScope: 'works' as const }])('recalculates when geometry settings change: %j', async changed => {
    const search = vi.fn(async () => 600)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    await cachedScoreWidth(score(), { ...settings, ...changed }, 'numbered', search)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('reuses widths when only measure numbers or playback presentation changes', async () => {
    const search = vi.fn(async () => 600)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    await cachedScoreWidth(score(), { ...settings, measureNumbers: true, sheetClass: 'different', paged: false }, 'numbered', search)
    expect(search).toHaveBeenCalledOnce()
  })

  it.each(['bad json', JSON.stringify({ version: 'code-and-fonts-a', entries: [['bad', -1], null, {}] })])('ignores damaged cache: %s', async stored => {
    localStorage.setItem(storageKey, stored)
    const search = vi.fn(async () => 600)
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    expect(search).toHaveBeenCalledOnce()
  })

  it('recalculates a matching record with an invalid width', async () => {
    const search = vi.fn(async () => 600)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    const cached = JSON.parse(localStorage.getItem(storageKey)!)
    cached.entries[0][1] = 601
    localStorage.setItem(storageKey, JSON.stringify(cached))
    expect(await cachedScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('bounds stored results and recomputes evicted entries', async () => {
    const search = vi.fn(async () => 600)
    for (let transpose = 0; transpose < 257; transpose++) {
      await cachedScoreWidth(score(), { ...settings, transpose }, 'numbered', search)
    }
    expect(JSON.parse(localStorage.getItem(storageKey)!).entries).toHaveLength(256)
    await cachedScoreWidth(score(), settings, 'numbered', search)
    expect(search).toHaveBeenCalledTimes(258)
  })

  it('continues searching when storage is unavailable', async () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('disabled') })
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(await cachedScoreWidth(score(), settings, 'numbered', async () => 600)).toBe(600)
  })

  it('does not store failed or cancelled searches', async () => {
    const failure = new Error('failed')
    await expect(cachedScoreWidth(score(), settings, 'numbered', async () => { throw failure })).rejects.toBe(failure)
    const controller = new AbortController()
    await expect(cachedScoreWidth(score(), settings, 'staff', async () => { controller.abort(); return 600 }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(localStorage.getItem(storageKey)).toBeNull()
  })

  it.each([{ systemCjk: true }, { development: true }])('bypasses persistence for unstable font/code contexts: %j', async option => {
    if ('development' in option) vi.stubEnv('PROD', false)
    const search = vi.fn(async () => 600)
    const input = { ...settings, ...option }
    await cachedScoreWidth(score(), input, 'numbered', search)
    await cachedScoreWidth(score(), input, 'numbered', search)
    expect(search).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(storageKey)).toBeNull()
  })
})

describe('published optimal widths', () => {
  it('uses generated defaults for all three modes without searching or writing local storage', async () => {
    const { createHash } = await import('node:crypto')
    const { serializeScoreWidth } = await import('./score-width-key')
    // resetModules above can create another module instance; register with the
    // same freshly imported cache used in this scenario.
    const { registerPrecomputedScoreWidths } = await import('./precomputed-score-widths')
    const { cachedScoreWidth: cached } = await import('./score-width-cache')
    const document = score()
    const modes = [
      { notation: 'numbered' as const, settings, width: 570 },
      { notation: 'numbered' as const, settings: { ...settings, fixedDo: true }, width: 600 },
      { notation: 'staff' as const, settings, width: 630 },
    ]
    registerPrecomputedScoreWidths({ version: 'code-and-fonts-a', entries: modes.map(mode => [
      createHash('sha256').update(serializeScoreWidth(document, mode.settings, mode.notation)).digest('hex'), mode.width,
    ]) })
    const search = vi.fn(async () => 660)
    for (const mode of modes) expect(await cached(score(), mode.settings, mode.notation, search)).toBe(mode.width)
    expect(search).not.toHaveBeenCalled()
    expect(localStorage.getItem(storageKey)).toBeNull()
    // A changed document or geometry setting must still search.
    expect(await cached(analyzeM3N('{4/4}\nN: 4 3 2 1 |||').score, settings, 'numbered', search)).toBe(660)
    expect(await cached(score(), { ...settings, transpose: 2 }, 'numbered', search)).toBe(660)
    expect(search).toHaveBeenCalledTimes(2)
  })
})
