/** Yield before the first candidate, then only after a short burst of layout.
 * Candidates and cancellation checks still run in the exact original order. */
export function scoreLayoutYield(schedule: () => Promise<unknown>, signal?: AbortSignal) {
  let until = -Infinity
  return async () => {
    signal?.throwIfAborted()
    if (performance.now() >= until) {
      await schedule()
      signal?.throwIfAborted()
      until = performance.now() + 8
    }
  }
}
