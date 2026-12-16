import { scoreLayoutConfig, applyScorePairGap, cacheScoreMinimumSpacing, scoreSpacingStretch, prepareScoreStretch, scoreStretchForce, type ScoreStretch, scoreBarlineGap, solveScoreSpacing, scoreReadingWindows, measureScoreRhythmicIntervals, type ScoreRhythmicInterval, type SpacingColumn } from '@m3n/numbered-notation/layout'
import { lyricPairGap } from '@m3n/numbered-notation'
import { ledgerGeometry, staffGlyphMetrics, staffMusicSize } from './staff-music-font.js'

const style = scoreLayoutConfig.staff
const engine = style.engine
const STAFF_SCALE = engine.scale

export type StaffMeasureMetrics = {
  balanceAdvance?: boolean
  minimumLyricGap?: number
  start: number; multiRestWidth: number; endInset: number
  leading?: boolean; closing?: boolean
  ties?: ReadonlyArray<{ start: number; end: number; minimum: number }>
  tieLeading?: number; tieTrailing?: number
  columns: ReadonlyArray<{ left: number; after: number; comfortLeft?: number; comfortAfter?: number; lyricLeft: number; lyricAfter: number; rhythmLeft: number; rhythmAfter: number; naturalAdvance: number; comfortWeight?: number; structural?: boolean; duration?: number; projectingInk?: boolean; accidental?: boolean; ledgerSide?: number; lyricRows: Array<{ lane: string; left: number; after: number }> }>
}
type StaffSpacingPreparation = { metrics: StaffMeasureMetrics; onsets: number[] }
/** Music and visible boundaries use the same hard-spacing solver as numbered notation.
 * A row's fixed structural prefix is outside this chain and never stretches or scores. */
const columnSpacings = new WeakMap<StaffMeasureMetrics, Map<number, {
  columns: SpacingColumn[]; notes: number[]; intervals: ScoreRhythmicInterval[]; minimumWidth: number; stretchWeight: number
}>>()
function staffColumnSpacing(metrics: StaffMeasureMetrics, spacing: number) {
  let variants = columnSpacings.get(metrics)
  if (!variants) { variants = new Map(); columnSpacings.set(metrics, variants) }
  const saved = variants.get(spacing)
  if (saved) return saved
  const columns: SpacingColumn[] = [], notes: number[] = [], intervals: ScoreRhythmicInterval[] = []
  const elements: Array<{ left: number; right: number; weight: number; comfortWeight?: number; boundary: boolean; structural?: boolean }> = []
  const neutral = scoreLayoutConfig.numbered.zeroDurationGapRatio
  if (metrics.leading) {
    columns.push({ cells: [{ lane: 'music', left: 0, right: 0, before: 0, after: 0 }] })
    elements.push({ left: 0, right: 0, weight: neutral, boundary: true })
  }
  const head = staffGlyphMetrics('noteheadBlack'), increment = staffMusicSize() / 4 * style.spacingIncrementSpaces
  const space = staffMusicSize() / 4
  const reach = (ledgerGeometry.reach + ledgerGeometry.halfStroke) * space
  const closest = head.right + (2 * ledgerGeometry.minimumReach + ledgerGeometry.gap) * space
  const columnSequence = metrics.columns
  // Sparse constraints can span several edges. Keep their full hard solution.
  const flexibleLedgers = !metrics.ties?.length && !columnSequence.some(column => column.lyricRows.length)
  for (let index = 0; index < columnSequence.length; index++) {
    const column = columnSequence[index]!
    notes.push(columns.length)
    const previous = columnSequence[index - 1]
    // Two simple heads on the same side share at least one ledger. An
    // accidental on the right note or a flag on the left keeps full clearance.
    const shared = flexibleLedgers && column.ledgerSide && previous?.ledgerSide === column.ledgerSide
      && column.left <= reach && previous.after <= head.right + reach
    const runMinimumBefore = shared ? closest : undefined
    columns.push({ duration: column.duration, projectingInk: column.projectingInk, runMinimumBefore, cells: [
      { lane: 'music', left: index === 0 ? Math.max(column.left, metrics.tieLeading ?? 0) : column.left,
        right: Math.max(column.after, index + 1 === metrics.columns.length ? metrics.tieTrailing ?? 0 : 0), before: 0, after: 0,
        stretchLeft: column.left, stretchRight: column.after },
      ...(metrics.ties ?? []).flatMap((tie, i) => index === tie.start || index === tie.end
        ? [{ lane: `tie-${i}`, sparse: true, left: 0, right: index === tie.start ? tie.minimum : 0,
          before: 0, after: 0, beforeStretch: 0, afterStretch: 0 }] : []),
      ...column.lyricRows.map(row => ({ lane: row.lane, sparse: true, left: row.left, right: row.after, before: 0, after: 0 })),
    ] })
    // Ledger protrusions constrain safe geometry but do not consume comfort clearance.
    elements.push({ left: column.comfortLeft ?? column.left, right: column.comfortAfter ?? column.after, comfortWeight: column.comfortWeight,
      weight: Math.max(0, (column.naturalAdvance - (head.right - head.left)) / increment), boundary: false, structural: Boolean(column.structural) })
  }
  if (metrics.closing) {
    columns.push({ cells: [{ lane: 'music', left: metrics.endInset, right: 0, before: 0, after: 0 }] })
    elements.push({ left: metrics.endInset, right: 0, weight: neutral, boundary: true })
  }
  for (let i = 1; i < elements.length; i++) {
    const left = elements[i - 1]!, right = elements[i]!
    // A bar's right gap is structural; its left gap carries the final time span.
    const weight = left.boundary ? 0 : right.boundary ? left.weight : right.structural ? neutral : left.weight
    const gap = left.boundary ? scoreBarlineGap('staff') / STAFF_SCALE
      : right.boundary ? space * Math.max(style.barlineMinimumGapSpaces, spacing * weight)
        : space * spacing * weight
    const half = gap / 2
    const before = columns[i - 1]!.cells[0]!, after = columns[i]!.cells[0]!
    before.right += half; after.left += half
    before.stretchRight = (before.stretchRight ?? before.right - half) + half
    after.stretchLeft = (after.stretchLeft ?? after.left - half) + half
    // Give the interior of a rapid, even run the same square-root response
    // as rhythmic comfort. Keep isolated pairs and both bar edges unchanged.
    const duration = columns[i]!.duration
    const inFastRun = duration !== undefined && duration < .5 && columns[i - 1]!.duration === duration
      && (columns[i - 2]?.duration === duration || columns[i + 1]?.duration === duration)
    const stretch = inFastRun ? Math.sqrt(weight) : Math.min(weight, 1)
    before.afterStretch = stretch; after.beforeStretch = stretch
    if (weight > 0) intervals.push({ start: i - 1, end: i, left: right.left, right: left.right,
      weight: right.structural ? neutral : left.comfortWeight ?? weight })
  }
  if (metrics.balanceAdvance) for (const column of columns) column.cells[0]!.balanceAdvance = true
  applyScorePairGap(columns, lyricPairGap(spacing, style.noteGapCandidates, metrics.minimumLyricGap) / STAFF_SCALE,
    lane => lane.startsWith('lyrics-'), (metrics.minimumLyricGap ?? 0) / (2 * STAFF_SCALE))
  // This chain belongs to immutable prepared metrics and one spacing tier.
  // Reuse the shared exact hard-spacing preparation across candidate widths.
  cacheScoreMinimumSpacing(columns)
  const solution = solveScoreSpacing(columns)
  const result = { columns, notes, intervals, minimumWidth: solution.minimumWidth, stretchWeight: solution.stretchWeight }
  variants.set(spacing, result)
  return result
}
function staffSpacingSolution(prepared: StaffSpacingPreparation, spacing: number, extra: number) {
  const base = staffColumnSpacing(prepared.metrics, spacing)
  const width = staffMinimumAtSpacing(prepared.metrics, spacing) - prepared.metrics.start + Math.max(0, extra)
  const solution = solveScoreSpacing(base.columns, Math.max(Number.EPSILON, width), true, { minimumOnly: true })
  return { base, positions: solution.positions, pressurePositions: solution.pressurePositions }
}
export function staffSpacingWeight(prepared: StaffSpacingPreparation) {
  return staffColumnSpacing(prepared.metrics, style.minimumNoteGap).stretchWeight
}
const measureStretchPlans = new WeakMap<StaffMeasureMetrics, Map<number, ScoreStretch>>()
export function staffSpacingStretch(prepared: StaffSpacingPreparation, spacing: number): ScoreStretch {
  let variants = measureStretchPlans.get(prepared.metrics)
  if (!variants) { variants = new Map(); measureStretchPlans.set(prepared.metrics, variants) }
  const cached = variants.get(spacing)
  if (cached) return cached
  const base = staffColumnSpacing(prepared.metrics, spacing)
  let plan = scoreSpacingStretch(base.columns)
  const reserved = Math.max(0, staffMinimumAtSpacing(prepared.metrics, spacing) - prepared.metrics.start - base.minimumWidth)
  if (reserved > 0) {
    const force = scoreStretchForce(plan, reserved)
    plan = prepareScoreStretch(plan.weights, plan.credits.map((credit, index) => Math.max(credit, force * plan.weights[index]!)))
  }
  // Empty/multi-rest cells still occupy their allocated measure width.
  if (!plan.order.length) plan = prepareScoreStretch([1])
  variants.set(spacing, plan)
  return plan
}
export function staffSpacingPositions(prepared: StaffSpacingPreparation, spacing: number, extra: number) {
  const { base, positions } = staffSpacingSolution(prepared, spacing, extra)
  return base.notes.map(index => positions[index]!)
}
export function staffReadingSpacing(prepared: StaffSpacingPreparation, spacing: number, extra: number) {
  const positions = staffSpacingPositions(prepared, spacing, extra)
  const reading = scoreReadingWindows(positions.map((x, index) => ({ beat: prepared.onsets[index]!, x,
    preferredNext: prepared.metrics.columns[index]!.naturalAdvance })))
  return { positions, reading, compressionPenalty: 0 }
}
/** Only real adjacent elements vote; no synthesized exterior half-duration samples. */
export function staffRhythmicSpacing(prepared: StaffSpacingPreparation, spacing: number, extra: number) {
  const { base, positions, pressurePositions } = staffSpacingSolution(prepared, spacing, extra)
  const result = measureScoreRhythmicIntervals(pressurePositions ?? positions, base.intervals)
  const anchors = base.notes.map(index => prepared.metrics.start + positions[index]!)
  const accidentalGaps: number[] = []
  const columns = prepared.metrics.columns
  for (let i = 1; i < columns.length; i++) {
    const a = columns[i - 1]!, b = columns[i]!
    if (a.accidental || b.accidental)
      accidentalGaps.push((anchors[i]! - anchors[i - 1]! - (a.comfortAfter ?? a.after) - (b.comfortLeft ?? b.left)) * STAFF_SCALE)
  }
  return { anchors, accidentalGaps, gap: result.clearance * STAFF_SCALE, weight: result.weight, gaps: result.gaps.map(gap => gap * STAFF_SCALE) }
}
export function staffMinimumAtSpacing(metrics: StaffMeasureMetrics, spacing: number, _reading = false): number {
  return Math.max(engine.minimumMeasureWidth, metrics.start + staffColumnSpacing(metrics, spacing).minimumWidth,
    metrics.start + metrics.multiRestWidth + (metrics.multiRestWidth ? metrics.endInset : 0))
}
