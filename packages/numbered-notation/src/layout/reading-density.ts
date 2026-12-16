import { scoreLayoutConfig } from '../score-layout-config.js'

/** Ordered music columns span barlines and count simultaneous voices once.
 * Use the page width even when an ending occupies only part of its frame. */
export function scoreVisualDensity(positions: readonly number[], pageWidth: number, accidentalGaps?: readonly number[], rhythmicGaps?: readonly number[]) {
  const { window, referenceWidth, unitIntervals, dense, comfortable } = scoreLayoutConfig.spacing.visualDensity
  if (positions.length < window) return 0
  const step = window - 1
  const tightBand = (comfortable - dense) / 3
  let sum = 0, close = 0
  for (let i = step; i < positions.length; i++) {
    const advance = (positions[i]! - positions[i - step]!) * referenceWidth / (pageWidth * step)
    close += Math.max(0, Math.min(1, (dense + tightBand - advance) / tightBand))
    const t = Math.max(0, Math.min(1, (comfortable - advance) / (comfortable - dense)))
    sum += t * t * (3 - 2 * t)
  }
  const mean = sum / (positions.length - step)
  const density = (mean * (positions.length - 1) / unitIntervals) ** 4
  // Count very tight windows separately so a short burst is still
  // visible in a row whose remaining columns are widely spaced.
  const run = density + (close / window) ** 2
  if (!accidentalGaps?.length) return run
  const unit = scoreLayoutConfig.costWeights.horizontalCrowding
  const target = scoreLayoutConfig.spacing.horizontalComfort.minimum
  // Rhythmic compression amplifies the penalty for projected ink.
  // Ramp from the comfort floor to full pressure over a sixth of the floor.
  let compression = 1
  if (rhythmicGaps) {
    if (!rhythmicGaps.length) return run
    const meanGap = rhythmicGaps.reduce((sum, gap) => sum + gap, 0) / rhythmicGaps.length
    compression = 1.5 * Math.max(0, Math.min(1, (target - meanGap) / (target / 6)))
  }
  let loss = 0, narrowPairs = 0
  for (const gap of accidentalGaps) {
    // Count repeated narrow clearances even on rhythmically open rows.
    // At reference width each pair ramps from zero at 8 px to one at 5 px.
    narrowPairs += Math.max(0, Math.min(1, (8 - gap * referenceWidth / pageWidth) / 3))
    const deficit = Math.max(0, 1 - Math.max(0, gap) * referenceWidth / (pageWidth * target))
    loss += Math.min(2, (2 * deficit) ** 2)
  }
  // One half-clearance pair contributes one loss unit. Ignore isolated
  // losses, then ramp up over half a window. For rows with pervasive
  // accidentals, ease the mean surcharge by at most a quarter so that
  // moving the crowding to a neighbouring row is less attractive.
  const isolated = Math.max(0, Math.min(1, 2 * loss / window - 2.5))
  const pairs = Math.max(window, accidentalGaps.length / 1.5)
  const scale = Math.max(.75, Math.min(1, window * 1.5 / accidentalGaps.length))
  const pressure = unit * loss / pairs * scale
  // Both terms describe the same ink. Charge only the larger penalty.
  const clearanceFloor = .22 * Math.max(0, narrowPairs - 7)
  return Math.hypot(run, Math.max(clearanceFloor, pressure * isolated * compression))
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
