import { normalizeGroups } from './formatting/groups.js'
import { normalizeLayout } from './formatting/layout.js'
import { normalizeSectionBarlines } from './formatting/barlines.js'
import { alignLyrics } from './formatting/lyrics.js'
import { formatContext, type FormatContext } from './formatting/shared.js'

export { normalizeSectionBarlines } from './formatting/barlines.js'
export { normalizeAdjacentBarlines } from './formatting/layout.js'

/** Formats equivalent spelling and layout without splitting or merging engraved events. */
export function formatM3N(source: string, context?: FormatContext) {
  const normalized = source.replace(/\r\n?/g, '\n')
  let current = normalized === source ? context : undefined
  const getContext = (value: string) => current = formatContext(value, current)
  const grouped = normalizeGroups(normalized, getContext(normalized))
  const laidOut = normalizeLayout(grouped)
  const barred = normalizeSectionBarlines(laidOut, getContext(laidOut))
  return alignLyrics(barred, getContext(barred))
}
