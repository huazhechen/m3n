import { measureComfortWidth, scoreHorizontalComfort, scoreVisualDensity } from '@m3n/numbered-notation/layout'
import { planScoreLinesGlobally, type ScoreLineCandidate, inheritedScoreEndingWidth, fitNaturalScoreRow, scoreEndingProbeWidth, selectScoreEndingWidth, type ScoreSpacingRow, scoreLayoutConfig, prepareScoreStretch, mergeScoreStretch, distributeScoreStretchGroups, inheritScoreStretchWidth, type ScoreStretch } from '@m3n/numbered-notation/layout'
import { createStaffPreparation, STAFF_SCALE } from './staff-measure-preparation.js'
import type { StaffPreparation } from './staff-measure-model.js'
import { staffMinimumAtSpacing, staffReadingSpacing, staffRhythmicClearance, staffRhythmicSpacing, staffSpacingWeight, staffSpacingStretch, type StaffMeasureMetrics } from './staff-spacing.js'
import { splitStaffMeasure, type StaffDocument, type StaffMeasure } from './staff-document.js'
import type { MeasureText } from './layout-svg.js'

export { STAFF_SCALE }

export function staffSectionLabelWidth(label: string, measureText: MeasureText): number {
  const content = label.replace(/[\t\r\n]/g, '').trim()
  return measureText(content, scoreLayoutConfig.staff.sectionLabel, true).width + scoreLayoutConfig.staff.sectionLabelInset
}

export type MeasuredStaffMeasure = { id: string; measure: StaffMeasure; body: number; reading: number; head: number; weight: number; inset: number; stretch?: readonly [ScoreStretch, ScoreStretch] }
export type StaffLine = { comfortWidth?: number; availableWidth?: number; visualDensityCost?: number; fullWidthVisualDensityCost?: number; fullWidthRhythmicGap?: number; fullWidthRhythmicGaps?: readonly number[]; measures: MeasuredStaffMeasure[]; minimum: number; reading?: number; localReadingPenalty?: number; target: number; weight: number; unitRhythmicGap?: number; rhythmicGaps?: readonly number[] }
type StaffMeasureDescription = { weight: number; beats: number; labelWidth: number }
export type StaffMeasureMinimum = ((measure: StaffMeasure, first: boolean, spacing: number) => number) & { preferred?: (measure: StaffMeasure, first: boolean, spacing: number) => number; localReading?: (measure: StaffMeasure, spacing: number, extra: number) => number; rhythmic?: (measure: StaffMeasure, first: boolean, spacing: number, extra: number) => { gap: number; weight: number; gaps: readonly number[]; anchors?: readonly number[]; accidentalGaps?: readonly number[] }; weight?: (measure: StaffMeasure) => number; split?: (measure: StaffMeasure, maximumBeats: number) => StaffMeasure[]; describe?: (measure: StaffMeasure) => StaffMeasureDescription; stretch?: (measure: StaffMeasure, first: boolean, spacing: number) => ScoreStretch }
// Only the built-in immutable measurement task opts in. Custom minimum
// functions remain live and may return different widths on later calls.
type MeasuredVariants = { labelWidth: number; values: Array<MeasuredStaffMeasure | undefined> }
const measuredTasks = new WeakMap<StaffMeasureMinimum, WeakMap<StaffMeasure, Map<number, MeasuredVariants>>>()
const clearanceProbes = new WeakMap<NonNullable<StaffMeasureMinimum['rhythmic']>,
  (measure: StaffMeasure, first: boolean, spacing: number, extra: number) => number>()
/** Fixed minima and private drawing models are prepared once in this task. */
export function createStaffMeasureMinimum(hasBass: boolean, measureText: MeasureText, preparation: StaffPreparation = createStaffPreparation()): StaffMeasureMinimum {
  const metrics = new WeakMap<StaffMeasure, Array<StaffMeasureMetrics | undefined>>()
  const widths = new WeakMap<StaffMeasure, Array<Map<number, number>>>()
  const minimum: StaffMeasureMinimum = (measure, first, spacing) => {
    let variants = widths.get(measure)
    if (!variants) { variants = [new Map(), new Map()]; widths.set(measure, variants) }
    const index = first ? 1 : 0
    const cached = variants[index]!.get(spacing)
    if (cached !== undefined) return cached
    let pair = metrics.get(measure)
    if (!pair) { pair = []; metrics.set(measure, pair) }
    let fixed = pair[index]
    if (!fixed) {
      fixed = pair[index] = preparation.measure(measure, first, hasBass, measureText).metrics
    }
    const value = staffMinimumAtSpacing(fixed, spacing)
    variants[index]!.set(spacing, value)
    return value
  }
  measuredTasks.set(minimum, new WeakMap())
  minimum.stretch = (measure, first, spacing) => staffSpacingStretch(preparation.measure(measure, first, hasBass, measureText), spacing)
  minimum.preferred = minimum
  const localReadings = new WeakMap<StaffMeasure, Map<string, number>>()
  minimum.localReading = (measure, spacing, extra) => {
    let variants = localReadings.get(measure)
    if (!variants) { variants = new Map(); localReadings.set(measure, variants) }
    const key = `${spacing}:${extra}`
    let penalty = variants.get(key)
    if (penalty === undefined) {
      penalty = staffReadingSpacing(preparation.measure(measure, false, hasBass, measureText), spacing, extra).compressionPenalty
      variants.set(key, penalty)
    }
    return penalty
  }
  minimum.rhythmic = (measure, first, spacing, extra) => staffRhythmicSpacing(preparation.measure(measure, first, hasBass, measureText), spacing, extra)
  clearanceProbes.set(minimum.rhythmic, (measure, first, spacing, extra) =>
    staffRhythmicClearance(preparation.measure(measure, first, hasBass, measureText), spacing, extra))
  const weights = new WeakMap<StaffMeasure, number>()
  minimum.weight = measure => {
    let weight = weights.get(measure)
    if (weight === undefined) {
      weight = staffSpacingWeight(preparation.measure(measure, false, hasBass, measureText)) || 1
      weights.set(measure, weight)
    }
    return weight
  }
  const descriptions = new WeakMap<StaffMeasure, StaffMeasureDescription>()
  minimum.describe = measure => {
    let description = descriptions.get(measure)
    if (!description) { description = describeStaffMeasure(measure, measureText); descriptions.set(measure, description) }
    return description
  }
  const splits = new WeakMap<StaffMeasure, Map<string, StaffMeasure[]>>()
  minimum.split = (measure, maximumBeats) => {
    const result = splitStaffMeasure(measure, maximumBeats)
    if (result.length < 2) return result
    let variants = splits.get(measure)
    if (!variants) { variants = new Map(); splits.set(measure, variants) }
    // The original measure fixes the end, event content, key and source. Only
    // common cut boundaries determine its immutable fragment descriptors.
    const key = result.map(fragment => fragment.beatOffset).join(':')
    const saved = variants.get(key)
    if (saved) return saved
    variants.set(key, result)
    return result
  }
  return minimum
}
function describeStaffMeasure(measure: StaffMeasure, measureText: MeasureText): StaffMeasureDescription {
  const label = measure.melody[0]?.event
  return {
    labelWidth: label?.sectionLabel ? staffSectionLabelWidth(label.sectionLabel, measureText) : 0,
    weight: Math.max(...[measure.melody, measure.bass].map(lane => lane.reduce((n, e) => n + Math.sqrt(e.beats), 0)), 1),
    beats: Math.max(...[measure.melody, measure.bass].map(lane => lane.reduce((n, e) => n + e.beats, 0))),
  }
}
/** Candidate-only graphs supply densities and measure identities to row
 * selection. Row-only consumers keep exact drawing/rhythm metrics without
 * rebuilding the already selected plan's unused candidate table. */
export function prepareStaffLineGraph(document: StaffDocument, width: number, equal: boolean, measureText: MeasureText, spacing: number,
  suppliedMinimum?: StaffMeasureMinimum, fixedMeasures?: readonly StaffMeasure[], options: { candidatesOnly?: boolean; rowsOnly?: boolean; pageWidth?: number; naturalSpacing?: boolean } = {}) {
  const minimum = suppliedMinimum ?? createStaffMeasureMinimum(document.hasBass, measureText, createStaffPreparation(document))
  const available = (width - scoreLayoutConfig.staff.contentEdgeInset) / STAFF_SCALE
  const measured: MeasuredStaffMeasure[] = []
  const descriptorCache = measuredTasks.get(minimum)
  const measureOne = (measure: StaffMeasure): MeasuredStaffMeasure => {
    let spacings = descriptorCache?.get(measure)
    let variants = spacings?.get(spacing)
    const full = !options.candidatesOnly
    if (variants) {
      const inline = variants.labelWidth && !measure.melody[0]?.event.sectionLabelBreakAfter && variants.labelWidth <= width / 2
      const saved = variants.values[Number(Boolean(inline)) + (full ? 2 : 0)]
      if (saved) return saved
    }
    const body = minimum(measure, false, spacing)
    const solo = minimum(measure, true, spacing)
    const label = measure.melody[0]?.event
    const { labelWidth, weight } = minimum.describe?.(measure) ?? describeStaffMeasure(measure, measureText)
    const inset = labelWidth && !label?.sectionLabelBreakAfter && labelWidth <= width / 2 ? labelWidth / STAFF_SCALE : 0
    const value: MeasuredStaffMeasure = { id: measure.id, measure, body, reading: minimum.preferred?.(measure, false, spacing) ?? body, head: solo - body + inset, inset, weight: minimum.weight?.(measure) ?? weight,
      stretch: !options.candidatesOnly && minimum.stretch ? [minimum.stretch(measure, false, spacing), minimum.stretch(measure, true, spacing)] : undefined }
    if (descriptorCache) {
      if (!spacings) { spacings = new Map(); descriptorCache.set(measure, spacings) }
      if (!variants) { variants = { labelWidth, values: [] }; spacings.set(spacing, variants) }
      variants.values[Number(Boolean(inset)) + (full ? 2 : 0)] = value
    }
    return value
  }
  const visit = (measure: StaffMeasure, depth = 0) => {
    const item = measureOne(measure)
    const occupied = item.body + item.head
    if (occupied > available && depth < 10) {
      const { beats } = minimum.describe?.(measure) ?? describeStaffMeasure(measure, measureText)
      const fragments = (minimum.split ?? splitStaffMeasure)(measure, beats * Math.max(0.1, (available - item.head - scoreLayoutConfig.staff.engine.fragmentSafetyInset) / Math.max(item.body, occupied - item.head)) * 0.85)
      if (fragments.length > 1) { fragments.forEach(f => visit(f, depth + 1)); return }
      if (item.body + item.head > available) throw new Error(`单个五线谱事件无法放入当前版宽：${measure.id}`)
    }
    measured.push(item)
  }
  if (fixedMeasures) fixedMeasures.forEach(measure => measured.push(measureOne(measure)))
  else document.measures.forEach(m => visit(m))
  const minimumFor = (members: MeasuredStaffMeasure[]) => equal
    ? Math.max(...members.map(m => m.body)) * members.length + members[0]!.head
    : members.reduce((sum, m) => sum + m.body, 0) + members[0]!.head
  const candidates: ScoreLineCandidate[][] = options.rowsOnly ? [] : measured.map((_, start) => {
    const rows: ScoreLineCandidate[] = []
    let bodyWidth = equal ? -Infinity : 0
    for (let end = start + 1; end <= measured.length; end++) {
      if (end > start + 1 && measured[end - 1]!.measure.force) break
      const body = measured[end - 1]!.body
      bodyWidth = equal ? Math.max(bodyWidth, body) : bodyWidth + body
      const occupied = (equal ? bodyWidth * (end - start) : bodyWidth) + measured[start]!.head
      if (occupied > available && end > start + 1) break
      rows.push({ end, density: occupied / available })
    }
    return rows
  })
  const inheritedTarget = (previous: StaffLine, line: StaffLine) => {
    const inherited = equal ? Math.max(line.minimum, (previous.target - previous.measures[0]!.head) / previous.measures.length * line.measures.length + line.measures[0]!.head)
      : inheritScoreStretchWidth({ minimumWidth: line.minimum, stretch: staffLineStretch(line) },
        { minimumWidth: previous.minimum, stretch: staffLineStretch(previous) }, previous.target)
    return inheritedScoreEndingWidth(line.minimum, inherited, available)
  }
  // A row's full-width metrics depend on its members, not on the other
  // breaks in the candidate plan. Ending shortening still uses each plan's
  // own preceding rows and never mutates these cached full-width metrics.
  type Rhythm = Pick<ScoreSpacingRow, 'gaps' | 'gap' | 'visualDensityCost'> & { comfortWidth: number; weight: number }
  const reference = scoreHorizontalComfort('staff').reference
  const measureClearance = minimum.rhythmic && clearanceProbes.get(minimum.rhythmic)
  const clearanceAt = (line: StaffLine, target: number, weight: number) => {
    if (weight <= 0) return undefined
    const extras = staffLineExtras(line, equal, target)
    let total = 0
    line.measures.forEach((member, index) => {
      const extra = Math.max(0, extras[index]!)
      total += measureClearance
        ? measureClearance(member.measure, index === 0, spacing, extra)
        : minimum.rhythmic!(member.measure, index === 0, spacing, extra).gap
    })
    return total / weight
  }
  const measureRhythm = (line: StaffLine): Rhythm => {
    const gaps: number[] = [], anchors: number[] = [], accidentalGaps: number[] = []
    const extras = staffLineExtras(line, equal)
    let clearance = 0, weight = 0, origin = 0
    line.measures.forEach((member, index) => {
      const extra = Math.max(0, extras[index]!)
      const result = minimum.rhythmic!(member.measure, index === 0, spacing, extra)
      clearance += result.gap
      weight += result.weight
      gaps.push(...result.gaps)
      if (result.accidentalGaps) accidentalGaps.push(...result.accidentalGaps)
      if (result.anchors) for (const x of result.anchors) anchors.push((origin + x) * STAFF_SCALE)
      origin += staffMeasureTarget(member, index, extras[index]!)
    })
    const gap = weight > 0 ? clearance / weight : undefined
    const comfortWidth = line.comfortWidth ?? measureComfortWidth(line.minimum, line.target, gap, reference,
      target => clearanceAt(line, target, weight))
    return { comfortWidth, gap, gaps, weight,
      visualDensityCost: scoreVisualDensity(anchors, options.pageWidth ?? width, accidentalGaps, gaps) }
  }
  const rowMetrics = new Map<number, { members: MeasuredStaffMeasure[]; minimumWidth: number; weight: number; rhythm?: Rhythm }>()
  const endingMetrics = new Map<string, Rhythm>()
  const makeLines = (ends: number[], shorten = true, begin = 0, rhythmic = true) => {
    const lines: StaffLine[] = []
    const rhythmWeights: number[] = []
    let start = begin
    for (const end of ends) {
      const key = start * (measured.length + 1) + end
      let metrics = rowMetrics.get(key)
      if (!metrics) {
        const members = measured.slice(start, end)
        metrics = { members, minimumWidth: minimumFor(members),
          weight: members.reduce((sum, member) => sum + member.weight, 0) }
        rowMetrics.set(key, metrics)
      }
      const { members, minimumWidth, weight } = metrics
      const line: StaffLine = { measures: members.slice(), minimum: minimumWidth, reading: minimumWidth,
        target: Math.max(available, minimumWidth), weight }
      if (rhythmic && minimum.rhythmic) {
        const rhythm = metrics.rhythm ??= measureRhythm(line)
        if (shorten) rhythmWeights.push(rhythm.weight)
        line.availableWidth = line.target
        line.comfortWidth = rhythm.comfortWidth
        line.unitRhythmicGap = line.fullWidthRhythmicGap = rhythm.gap
        line.rhythmicGaps = line.fullWidthRhythmicGaps = rhythm.gaps
        line.visualDensityCost = line.fullWidthVisualDensityCost = rhythm.visualDensityCost
      }
      lines.push(line); start = end
    }
    // Ending policy and row weighting are shared with numbered notation.
    // Cached metrics above remain immutable full-width trials.
    if (shorten && rhythmic && minimum.rhythmic) {
      let preceding: ScoreSpacingRow[] = []
      const profile = (line: StaffLine): ScoreSpacingRow => ({ gap: line.unitRhythmicGap,
        gaps: line.rhythmicGaps ?? [], visualDensityCost: line.visualDensityCost, width: line.target, available })
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!, previous = lines[i - 1], next = lines[i + 1]
        if (line.measures[0]!.measure.section) preceding = []
        const sectionEnding = !next || next.measures[0]!.measure.section
        if (sectionEnding && (options.naturalSpacing || (previous && !line.measures[0]!.measure.section))) {
          if (line.minimum < line.target) {
            const measure = (target: number) => {
              if (options.naturalSpacing) return { ...measureRhythm({ ...line, target }), width: target, available }
              const trial: StaffLine = { ...line, target }
              const key = `${line.measures.map(member => `${member.id}@${member.measure.beatOffset ?? 0}`).join(',')}:${target}`
              let metrics = endingMetrics.get(key)
              if (!metrics) {
                metrics = measureRhythm(trial)
                endingMetrics.set(key, metrics)
              }
              return { ...metrics, width: target, available }
            }
            const gapAt = measureClearance && ((target: number) => clearanceAt(line, target, rhythmWeights[i]!))
            const selected = options.naturalSpacing
              ? fitNaturalScoreRow(line.minimum, profile(line), measure, scoreHorizontalComfort('staff'))
              : selectScoreEndingWidth(line.minimum, inheritedTarget(previous!, line), profile(line), preceding, measure, scoreHorizontalComfort('staff'), gapAt)
            line.target = selected.width
            line.unitRhythmicGap = selected.gap; line.rhythmicGaps = selected.gaps
            line.visualDensityCost = selected.visualDensityCost
          }
        }
        preceding.push(profile(line))
      }
    }
    // Custom adapters without interval geometry can preserve inherited width,
    // but cannot make a comfort comparison from density alone.
    if (shorten && rhythmic && !minimum.rhythmic) for (let i = 1; i < lines.length; i++) {
      const line = lines[i]!, next = lines[i + 1]
      if ((!next || next.measures[0]!.measure.section) && !line.measures[0]!.measure.section)
        line.target = inheritedTarget(lines[i - 1]!, line)
    }
    return lines
  }
  const endingProbe = (line: StaffLine) => {
    const midpoint = scoreEndingProbeWidth(line.minimum, line.target, available)
    return midpoint === undefined ? undefined : measureRhythm({ ...line, target: midpoint }).gap
  }
  return { candidates, measured, makeLines, inheritedTarget, endingProbe }
}

export function planStaffLines(document: StaffDocument, width: number, equal: boolean, measureText: MeasureText, spacing: number,
  suppliedMinimum?: StaffMeasureMinimum, _rowCost = 1): StaffLine[] {
  const graph = prepareStaffLineGraph(document, width, equal, measureText, spacing, suppliedMinimum)
  return graph.makeLines(planScoreLinesGlobally(graph.candidates))
}

type LineStretch = { groups: ScoreStretch[]; merged: ScoreStretch }
const lineStretchPlans = new WeakMap<StaffLine, LineStretch>()
// Allocated widths change the force, never the spring breakpoints. Sharing
// by the first prepared spring still requires every group to match exactly.
const mergedPlans = new WeakMap<ScoreStretch, Map<number, LineStretch>>()
function staffLinePlans(line: StaffLine) {
  const saved = lineStretchPlans.get(line)
  if (saved) return saved
  const first = line.measures[0]?.stretch?.[1]
  let bucket = first && mergedPlans.get(first)
  let plans = bucket?.get(line.measures.length)
  if (!plans || !line.measures.every((member, i) => member.stretch?.[i === 0 ? 1 : 0] === plans!.groups[i])) {
    const groups = line.measures.map((member, index) => member.stretch?.[index === 0 ? 1 : 0] ?? prepareScoreStretch([member.weight]))
    plans = { groups, merged: mergeScoreStretch(groups) }
    if (first) {
      if (!bucket) mergedPlans.set(first, bucket = new Map())
      bucket.set(groups.length, plans)
    }
  }
  lineStretchPlans.set(line, plans)
  return plans
}
export function staffLineStretch(line: StaffLine): ScoreStretch { return staffLinePlans(line).merged }
/** Inline headings offset the whole system and never stretch the first measure. */
export function staffMeasureTarget(member: MeasuredStaffMeasure, index: number, extra: number) {
  return member.body + (index === 0 ? member.head - member.inset : 0) + extra
}

/** The same allocation drives rhythmic scoring and final measure drawing. */
export function staffLineExtras(line: StaffLine, equal: boolean, target = line.target): number[] {
  if (equal) return line.measures.map(member => (target - line.measures[0]!.head) / line.measures.length - member.body)
  const { groups, merged } = staffLinePlans(line)
  return distributeScoreStretchGroups(groups, Math.max(0, target - line.minimum), merged)
}
