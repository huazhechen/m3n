import { cacheScoreInkSeparation } from './ink-separation.js'
import type { ScoreInk } from './geometry.js'
import type { ScorePageBlock } from './geometry.js'

const sortedInk = new WeakMap<readonly ScoreInk[], { axis: number; pieces: ScoreInk[] }>()

/** Immutable proof channels share their sorted primitives and exact contours. */
export function sortedScorePageInk(ink: readonly ScoreInk[], axis = 0, immutable = false) {
  const cached = immutable && sortedInk.get(ink)
  if (cached && cached.axis === axis) return cached.pieces
  let sorted = true
  for (let index = 1; index < ink.length; index++) sorted &&= ink[index - 1]!.left <= ink[index]!.left
  const pieces = axis === 0 && immutable && sorted && !Object.isFrozen(ink)
    ? ink as ScoreInk[]
    : ink.map(piece => axis === 0 ? piece : ({ ...piece, top: piece.top - axis, bottom: piece.bottom - axis }))
      .sort((a, b) => a.left - b.left)
  if (immutable) {
    sortedInk.set(ink, { axis, pieces })
    cacheScoreInkSeparation(pieces)
  }
  return pieces
}

export type ScorePageGeometry = {
  top: number; bottom: number; coreTop: number; coreBottom: number; music: boolean
  scale: number; gap?: number; edgeGap: number; before: number; resolved: boolean; sorted: boolean
  ink: ScoreInk[]; boundaryInk: ScoreInk[]; edgeInk: (ScoreInk & { gap: number })[]
}

const immutableGeometry = new WeakMap<ScorePageBlock, ScorePageGeometry>()
/** Normalize once around the row baseline; identical page edges, cores and
 * primitive semantics are consumed by rendering and optimistic search. */
export function scorePageGeometry(block: ScorePageBlock, immutable = false): ScorePageGeometry {
  const saved = immutable ? immutableGeometry.get(block) : undefined
  if (saved) return saved
  const axis = block.baseline ?? 0
  // Immutable adapters already use baseline coordinates in the common case.
  // Keep their primitive identity (including shared boundary ink), while the
  // map below still gives the paginator private arrays for sorting.
  const borrow = immutable && axis === 0 && !Object.is(axis, -0)
  const shift = <T extends ScoreInk>(piece: T): T => borrow ? piece : ({ ...piece, top: piece.top - axis, bottom: piece.bottom - axis })
  const ink = (block.ink ?? []).map(shift), boundaryInk = (block.boundaryInk ?? []).map(shift), edgeInk = (block.edgeInk ?? []).map(shift)
  for (const pieces of [ink, boundaryInk, edgeInk]) cacheScoreInkSeparation(pieces)
  let top = 0, bottom = 0
  for (const pieces of [ink, boundaryInk, edgeInk]) for (const piece of pieces) {
    top = Math.min(top, piece.top); bottom = Math.max(bottom, piece.bottom)
  }
  const value = { ink, boundaryInk, edgeInk, top, bottom, coreTop: block.core ? block.core.top - axis : top,
    coreBottom: block.core ? block.core.bottom - axis : bottom, music: Boolean(block.core),
    scale: block.coreGapScale ?? 1, gap: block.coreGapBefore, edgeGap: Math.max(0, ...edgeInk.map(piece => piece.gap)), before: block.gapBefore ?? 0,
    resolved: Boolean(block.resolvedInk), sorted: false }
  if (immutable) immutableGeometry.set(block, value)
  return value
}

const visualInk = new WeakMap<ScorePageBlock, ScoreInk[]>()
export function visualPieces(item: Pick<ScorePageGeometry, 'ink' | 'boundaryInk' | 'edgeInk'> & { block: ScorePageBlock }) {
  let pieces = visualInk.get(item.block)
  if (!pieces) { pieces = [...item.ink, ...item.boundaryInk, ...item.edgeInk]; visualInk.set(item.block, pieces) }
  return pieces
}
