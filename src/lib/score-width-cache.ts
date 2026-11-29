import type { ScoreDocument } from '@m3n/notation'
import type { ScoreRenderInput } from './render-score'
import { widthMinimum, widthMaximum, widthSearchStrategy } from '../../tools/scorebook-width.mjs'

type Settings = Omit<ScoreRenderInput, 'scoreDocument'>
const storageKey = 'm3n:optimal-widths:v1'
const maximumEntries = 256
const validWidth = (width: unknown): width is number => typeof width === 'number' && Number.isInteger(width) && width >= widthMinimum && width <= widthMaximum && (width - widthMinimum) % 6 === 0

type Cache = { version: string; entries: Array<[string, number]> }
function read(version: string): Cache {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Cache | null
    if (value?.version === version && Array.isArray(value.entries)) return {
      version, entries: value.entries.filter(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && validWidth(entry[1])).slice(-maximumEntries),
    }
  } catch { /* Storage can be disabled or contain damaged data. */ }
  return { version, entries: [] }
}

/** Cache only completed exact searches with bundled, deterministic fonts. */
export async function cachedScoreWidth(score: ScoreDocument, settings: Settings, notation: 'numbered' | 'staff', search: () => Promise<number>, signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted()
  const version = import.meta.env.VITE_WIDTH_CACHE_VERSION as string | undefined
  if (!import.meta.env.PROD || !version || settings.systemCjk || !globalThis.crypto?.subtle) return search()
  let key: string
  try {
    const serialized = JSON.stringify([widthSearchStrategy, score, {
      notation, fixedDo: settings.fixedDo ?? settings.notationMode === 'fixed',
      transpose: settings.transpose ?? 0, tempoScale: settings.tempoScale ?? 1,
      includeBass: settings.includeBass ?? true, fontScope: settings.fontScope ?? null,
      pageMargin: settings.pageMargin ?? 0, coreGap: settings.coreGap ?? null,
    }], (_key, value: unknown) => value instanceof Map ? { mapEntries: [...value.entries()] } : value)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))
    key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  } catch { return search() }
  signal?.throwIfAborted()
  const cached = read(version).entries.find(entry => entry[0] === key)
  if (cached) return cached[1]
  const width = await search()
  signal?.throwIfAborted()
  if (validWidth(width)) {
    try {
      const cache = read(version)
      cache.entries = cache.entries.filter(entry => entry[0] !== key).concat([[key, width]]).slice(-maximumEntries)
      localStorage.setItem(storageKey, JSON.stringify(cache))
    } catch { /* A full or unavailable store must not prevent rendering. */ }
  }
  return width
}
