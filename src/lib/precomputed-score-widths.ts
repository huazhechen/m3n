import { validScoreWidth } from '@m3n/numbered-notation/layout'

export type PrecomputedScoreWidths = { version: string; entries: Array<[string, number]> }
const widths = new Map<string, number>()
let registeredVersion: string | undefined
const requests = new Map<string, Promise<void>>()

export function registerPrecomputedScoreWidths(value: unknown) {
  const data = value as Partial<PrecomputedScoreWidths> | null
  if (!data || data.version !== import.meta.env.VITE_WIDTH_CACHE_VERSION || !Array.isArray(data.entries)) return
  // Validate the complete resource before publishing any of it.
  if (!data.entries.every(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && /^[a-f0-9]{64}$/.test(entry[0]) && validScoreWidth(entry[1]))) return
  if (registeredVersion !== data.version) widths.clear()
  registeredVersion = data.version
  for (const [key, width] of data.entries) widths.set(key, width)
}

export function precomputedScoreWidth(key: string) { return registeredVersion === import.meta.env.VITE_WIDTH_CACHE_VERSION ? widths.get(key) : undefined }

/** Optional acceleration: a missing or stale resource must not prevent reading. */
export function preparePrecomputedScoreWidths(url?: string): Promise<void> {
  if (!url) return Promise.resolve()
  let pending = requests.get(url)
  if (!pending) {
    pending = (async () => {
      const response = await fetch(url)
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Invalid width resource')
      registerPrecomputedScoreWidths(await response.json())
    })().catch(() => { requests.delete(url) })
    requests.set(url, pending)
  }
  return pending
}
