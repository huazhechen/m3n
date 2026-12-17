/** Treat arithmetic roundoff as equality without rounding stored coordinates. */
export function scoreNumbersEqual(a: number, b: number): boolean {
  return a === b || Number.isFinite(a) && Number.isFinite(b)
    && Math.abs(a - b) <= 64 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b))
}

/** Deduplicate complete fixed partitions before engraving or pagination. */
export class ScoreBreakPlanCache<T> {
  private readonly plans = new Map<string, T>()
  hits = 0
  get(rows: readonly string[]): T | undefined {
    const value = this.plans.get(JSON.stringify(rows))
    if (value !== undefined) this.hits++
    return value
  }
  set(rows: readonly string[], value: T): void { this.plans.set(JSON.stringify(rows), value) }
}

/** Row geometry within one width. Adapters supply semantic/context identity and
 * every coordinate-producing input; matching break endpoints alone is unsafe.
 * Values retain their original geometry, with no binning or affine warping.
 * Inputs expanded by a later solve can opt into exact comparison. */
export class ScoreRowGeometryCache<T> {
  private readonly rows = new Map<string, { coordinates: readonly number[]; value: T }[]>()
  constructor(private readonly equal = scoreNumbersEqual) {}
  hits = 0
  get(context: string, coordinates: readonly number[]): T | undefined {
    const match = this.rows.get(context)?.find(row => row.coordinates.length === coordinates.length
      && row.coordinates.every((value, index) => this.equal(value, coordinates[index]!)))
    if (match) this.hits++
    return match?.value
  }
  set(context: string, coordinates: readonly number[], value: T): void {
    const bucket = this.rows.get(context) ?? []
    bucket.push({ coordinates: [...coordinates], value })
    this.rows.set(context, bucket)
  }
}
