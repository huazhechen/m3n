// @vitest-environment jsdom
import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import type { WidthNotation, WidthSettings } from './score-width-key'

const score = (notes = '1 2 3 4') => analyzeM3N(`{4/4}\nN: ${notes} |||`).score
const settings = { fontScope: 'library' as const }

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'current')
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('localStorage', {
    getItem: vi.fn(() => { throw new Error('Storage unavailable') }),
    setItem: vi.fn(() => { throw new Error('Storage unavailable') }),
  })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function fixture() {
  const { resolveScoreWidth } = await import('./score-width')
  const { registerPrecomputedScoreWidths } = await import('./precomputed-score-widths')
  const { serializeScoreWidth } = await import('./score-width-key')
  const publish = (modes: Array<{ settings: WidthSettings; notation: WidthNotation; width: number }>) => {
    registerPrecomputedScoreWidths({ version: 'current', entries: modes.map(mode => [
      createHash('sha256').update(serializeScoreWidth(score(), mode.settings, mode.notation)).digest('hex'), mode.width,
    ]) })
  }
  return { resolveScoreWidth, publish }
}

describe('score width resolution', () => {
  it('uses published defaults for all three modes without browser storage or search', async () => {
    const { resolveScoreWidth, publish } = await fixture()
    const modes = [
      { settings, notation: 'numbered' as const, width: 570 },
      { settings: { ...settings, notationMode: 'fixed' as const }, notation: 'numbered' as const, width: 600 },
      { settings, notation: 'staff' as const, width: 630 },
    ]
    publish(modes)
    const search = vi.fn(async () => 660)
    for (const mode of modes) expect(await resolveScoreWidth(score(), mode.settings, mode.notation, search)).toBe(mode.width)
    expect(search).not.toHaveBeenCalled()
    expect(localStorage.getItem).not.toHaveBeenCalled()
    expect(localStorage.setItem).not.toHaveBeenCalled()
  })

  it('searches on every request without published data and never persists results', async () => {
    const { resolveScoreWidth } = await fixture()
    const search = vi.fn().mockResolvedValueOnce(600).mockResolvedValueOnce(624)
    expect(await resolveScoreWidth(score(), settings, 'numbered', search)).toBe(600)
    expect(await resolveScoreWidth(score(), settings, 'numbered', search)).toBe(624)
    expect(search).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem).not.toHaveBeenCalled()
    expect(localStorage.setItem).not.toHaveBeenCalled()
  })

  it.each([{ transpose: 2 }, { tempoScale: 1.2 }, { includeBass: false }, { pageMargin: 12 }, { coreGap: 25 }, { fontScope: 'works' as const }, { systemCjk: true }])('searches when geometry settings differ: %j', async changed => {
    const { resolveScoreWidth, publish } = await fixture()
    publish([{ settings, notation: 'numbered', width: 600 }])
    const search = vi.fn(async () => 660)
    expect(await resolveScoreWidth(score(), { ...settings, ...changed }, 'numbered', search)).toBe(660)
    expect(search).toHaveBeenCalledOnce()
  })

  it('searches for changed note data or a different dependency version', async () => {
    const { resolveScoreWidth, publish } = await fixture()
    publish([{ settings, notation: 'numbered', width: 600 }])
    const search = vi.fn(async () => 660)
    expect(await resolveScoreWidth(score('4 3 2 1'), settings, 'numbered', search)).toBe(660)
    vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'new')
    expect(await resolveScoreWidth(score(), settings, 'numbered', search)).toBe(660)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('reuses published geometry when only measure numbers or presentation change', async () => {
    const { resolveScoreWidth, publish } = await fixture()
    publish([{ settings, notation: 'numbered', width: 600 }])
    const search = vi.fn(async () => 660)
    const presentation = { ...settings, measureNumbers: true, sheetClass: 'different', paged: false }
    expect(await resolveScoreWidth(score(), presentation, 'numbered', search)).toBe(600)
    expect(search).not.toHaveBeenCalled()
  })

  it.each(['missing', 'failed'])('falls back to search when hashing is %s', async mode => {
    const { resolveScoreWidth } = await fixture()
    vi.stubGlobal('crypto', mode === 'missing' ? {} : { subtle: { digest: async () => { throw new Error('Hash unavailable') } } })
    expect(await resolveScoreWidth(score(), settings, 'staff', async () => 600)).toBe(600)
  })

  it('propagates search errors and rejects cancellation before and after search', async () => {
    const { resolveScoreWidth } = await fixture()
    const failure = new Error('Search failed')
    await expect(resolveScoreWidth(score(), settings, 'numbered', async () => { throw failure })).rejects.toBe(failure)
    const controller = new AbortController()
    await expect(resolveScoreWidth(score(), settings, 'staff', async () => { controller.abort(); return 600 }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    const search = vi.fn(async () => 600)
    await expect(resolveScoreWidth(score(), settings, 'staff', search, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(search).not.toHaveBeenCalled()
  })
})
