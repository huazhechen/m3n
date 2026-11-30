import { m3nDirectiveDefinitions } from './directives.js'
const intervalKind = (name: string) => m3nDirectiveDefinitions.get(name)?.canonical ?? name

/** Named closes match the latest open interval of that spelling; anonymous
 * closes match the latest interval still open, even after a crossing close.
 * Aliases cannot be used to cross two intervals of the same musical kind. */
export function m3nIntervalCloseIndex(active: readonly { name: string }[], name?: string | null): number {
  if (!name) return active.length - 1
  const index = active.findLastIndex(interval => interval.name === name)
  return index < 0 || active.slice(index + 1).some(interval => intervalKind(interval.name) === intervalKind(name)) ? -1 : index
}
