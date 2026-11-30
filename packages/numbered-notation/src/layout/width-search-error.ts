export type WidthTimings = Record<string, number | Record<string, number>>

/** A candidate discarded only after an exact bound proves it cannot win. */
export class WidthSearchPruned extends Error {
  timings?: WidthTimings
  constructor(message?: string, timings?: WidthTimings) {
    super(message)
    if (timings) this.timings = { ...timings }
  }
}
