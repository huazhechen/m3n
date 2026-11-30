import type { ScoreDocument } from '@m3n/notation'
import { serializeScoreWidth, type WidthSettings, type WidthNotation } from './score-width-key'
import { precomputedScoreWidth } from './precomputed-score-widths'

/** Published defaults bypass search; other documents and settings search exactly. */
export async function resolveScoreWidth(score: ScoreDocument, settings: WidthSettings, notation: WidthNotation, search: () => Promise<number>, signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted()
  let key: string | undefined
  if (import.meta.env.VITE_WIDTH_CACHE_VERSION && !settings.systemCjk && globalThis.crypto?.subtle) {
    try {
      const serialized = serializeScoreWidth(score, settings, notation)
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))
      key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    } catch { /* Unavailable hashing must not prevent runtime layout. */ }
  }
  signal?.throwIfAborted()
  if (key) {
    const generated = precomputedScoreWidth(key)
    if (generated !== undefined) return generated
  }
  const width = await search()
  signal?.throwIfAborted()
  return width
}
