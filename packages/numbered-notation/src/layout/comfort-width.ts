import { scoreLayoutConfig } from '../score-layout-config.js'

/** Invert the adapter's measured gap curve in its own width units. The
 * reference is a target, never a new minimum for lyrics or musical ink.
 * Reuse the full trial; secant steps stay bracketed even across plateaus. */
export function measureComfortWidth(minimum: number, width: number, gap: number | undefined,
  reference: number, measure: (width: number) => number | undefined): number {
  if (gap === undefined) return minimum
  let low = minimum, high = Math.max(width, minimum + 1)
  let left = measure(low)
  if (left === undefined || left >= reference) return minimum
  let right = high === width ? gap : measure(high)
  // A rigid row may never attain the reference, even far outside its frame.
  for (let i = 0; i < 10 && right !== undefined && right < reference; i++) {
    low = high
    left = right
    high *= 2
    right = measure(high)
  }
  if (right === undefined || right < reference) return minimum
  for (let i = 0; i < 70; i++) {
    const probe = i % 5 === 4 ? (low + high) / 2 : low + (high - low) * (reference - left) / (right - left)
    if (high - low < 1e-8 || probe <= low || probe >= high) return probe
    const value = measure(probe)
    if (value === undefined) return minimum
    if (Math.abs(value - reference) < 1e-10) return probe
    if (value < reference) { low = probe; left = value }
    else { high = probe; right = value }
  }
  return (low + high) / 2
}

/** The ratio is invariant under conversion between staff and page units. */
export function comfortWidthDeviation(comfortWidth: number | undefined, width: number) {
  return comfortWidth === undefined || width <= 0 ? 0 : (comfortWidth - width) / width
}

export function scoreWidthVariation(deviations: readonly number[]) {
  if (deviations.length < 2) return 0
  const mean = deviations.reduce((sum, x) => sum + x, 0) / deviations.length
  return scoreLayoutConfig.costWeights.uneven * deviations.reduce((sum, x) => sum + (x - mean) ** 2, 0) / deviations.length
}
