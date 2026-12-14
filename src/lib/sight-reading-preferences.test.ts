import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readSightReadingPreferences, writeSightReadingPreferences } from './sight-reading-preferences'

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  })
})
afterEach(() => vi.unstubAllGlobals())

it('ignores removed layout settings while preserving the remaining preferences', () => {
  for (const buttonLayout of ['harmonica', 'sequential']) {
    localStorage.setItem('m3n:sight-reading', JSON.stringify({
      buttonLayout, buttons: 'holes', labelMode: 'pitch', soundEnabled: false,
      microphone: true, continuous: true,
      settings: { key: 'G', lastHole: 5, rhythms: [], tempo: 80 },
    }))
    const preferences = readSightReadingPreferences()
    expect(preferences).toMatchObject({
      labelMode: 'pitch', soundEnabled: false, microphone: true, continuous: true,
      settings: { key: 'G', lastHole: 5, rhythms: [], tempo: 80 },
    })
    expect(preferences).not.toHaveProperty('buttonLayout')
    expect(preferences).not.toHaveProperty('buttons')
    writeSightReadingPreferences(preferences)
    expect(JSON.parse(localStorage.getItem('m3n:sight-reading')!)).toEqual(preferences)
  }
})
