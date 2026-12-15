import { scoreLayoutConfig } from '../score-layout-config.js'

/** Ordered music columns span barlines and count simultaneous voices once.
 * Use the page width even when an ending occupies only part of its frame. */
export function scoreVisualDensity(positions: readonly number[], pageWidth: number, accidentalGaps?: readonly number[]) {
  const { window, referenceWidth, unitIntervals, dense, comfortable } = scoreLayoutConfig.spacing.visualDensity
  if (positions.length < window) return 0
  const step = window - 1
  let sum = 0
  for (let i = step; i < positions.length; i++) {
    const advance = (positions[i]! - positions[i - step]!) * referenceWidth / (pageWidth * step)
    const t = Math.max(0, Math.min(1, (comfortable - advance) / (comfortable - dense)))
    sum += t * t * (3 - 2 * t)
  }
  const mean = sum / (positions.length - step)
  const run = (mean * (positions.length - 1) / unitIntervals) ** 4
  // A projecting accidental can leave very little readable space despite
  // generous center distances. Count each affected pair once, using music
  // extents only. One window of half-clearance pairs costs one crowding unit.
  if (!accidentalGaps?.length) return run
  const target = scoreLayoutConfig.spacing.horizontalComfort.minimum
  let loss = 0
  for (const gap of accidentalGaps) {
    const deficit = Math.max(0, 1 - Math.max(0, gap) * referenceWidth / (pageWidth * target))
    loss += Math.min(2, (2 * deficit) ** 2)
  }
  // Fade isolated pairs in over half a window. Beyond one and a half
  // windows use mean severity so that a key full of accidentals does
  // not incur an unbounded surcharge merely for its spelling.
  const isolated = Math.min(1, 2 * loss / window)
  const pairs = Math.max(window, accidentalGaps.length / 1.5)
  const pressure = scoreLayoutConfig.costWeights.horizontalCrowding * loss / pairs
  return Math.hypot(run, pressure * isolated)
}

/** Reading diagnostics use each notation's own preferred advances, not ink
 * coverage. Windows never cross a measure or voice boundary. */
export type ReadingPoint = { beat: number; x: number; preferredNext: number }
export function scoreReadingWindows(points: readonly ReadingPoint[]) {
  const windows: { start: number; end: number; beats: number; events: number; actual: number; preferred: number; ratio: number }[] = []
  for (let start = 0; start + 1 < points.length; start++) {
    let preferred = 0
    for (let end = start + 1; end < points.length; end++) {
      const duration = points[end]!.beat - points[start]!.beat
      if (duration > 2 + 1e-7) break
      preferred += points[end - 1]!.preferredNext
      const actual = points[end]!.x - points[start]!.x
      windows.push({ start, end, beats: duration <= 1 + 1e-7 ? 1 : 2, events: end - start + 1,
        actual, preferred, ratio: preferred / Math.max(actual, 1e-6) })
    }
  }
  return { windows, worstRatio: Math.max(1, ...windows.map(window => window.ratio)),
    penalty: windows.reduce((sum, window) => sum + Math.max(0, window.ratio - 1) ** 2, 0) / Math.max(1, windows.length) }
}
