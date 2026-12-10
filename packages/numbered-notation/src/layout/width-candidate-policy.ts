/** A search bound belongs to one synchronous numeric measurement. */
export type ScoreWidthCandidateBound = Readonly<{ width: number; quality: number }>
export type ScoreFontCostRange = Readonly<{ minimum: number; maximum: number }>
export type ScoreWidthCandidatePolicy = Readonly<{ compactSpacing?: boolean; widthBound?: ScoreWidthCandidateBound; pageCostWeight?: number; fontCostRange?: ScoreFontCostRange }>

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
