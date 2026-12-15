/** A search bound belongs to one synchronous numeric measurement. */
export type ScoreWidthCandidateBound = Readonly<{ width: number; quality: number }>
export type ScoreFontCostRange = Readonly<{ minimum: number; maximum: number }>
export type ScoreWidthScreen = { kind: 'representatives'; protectSinglePage: boolean; wideRange?: boolean; longScore?: boolean }
  | { kind: 'nearby'; width: number; rows: number; perCount?: number }
export type ScoreWidthCandidatePolicy = Readonly<{
  screen?: ScoreWidthScreen
  /** Opaque identity for one width in one search, shared across passes. */
  geometryKey?: object
  widthBound?: ScoreWidthCandidateBound; pageCostWeight?: number; fontCostRange?: ScoreFontCostRange }>

export const exactScoreWidthPolicy: ScoreWidthCandidatePolicy = Object.freeze({})
let activePolicy = exactScoreWidthPolicy

export function scoreWidthPolicyState(): ScoreWidthCandidatePolicy { return activePolicy }

/** Fonts and browser scheduling stay outside this synchronous geometry scope. */
export function withScoreWidthCandidatePolicy<T>(policy: ScoreWidthCandidatePolicy | undefined, measure: () => T): T {
  if (policy === undefined) return measure()
  const previous = activePolicy
  activePolicy = policy
  try {
    const result = measure()
    if (result && typeof (result as { then?: unknown }).then === 'function') throw new Error('Width candidate policy scope must be synchronous')
    return result
  } finally { activePolicy = previous }
}

/** The search owns the only strong references to the per-width keys. */
export function createWidthGeometryCache<T>(create: () => T) {
  const entries = new WeakMap<object, T>()
  return () => {
    const key = scoreWidthPolicyState().geometryKey
    if (!key) return create()
    if (!entries.has(key)) entries.set(key, create())
    return entries.get(key)!
  }
}
