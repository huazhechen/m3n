import type { ScoreInk } from './geometry.js'
import { scoreLayoutConfig } from '../score-layout-config.js'

/** One spacing tier is an indivisible set of music and lyric constraints. */
export type ScoreSpacingTier = Readonly<{ noteGap: number; lyricGap: number }>

/** Keep hard geometry identical. Let the whole score objective choose
 * between rhythmic pressure and pressure balanced with visible advance. */
export function scoreStretchCandidates(rules: readonly ScoreSpacingTier[]) {
  const baseline = rules.map(rule => ({ ...rule, balanceAdvance: false }))
  return baseline.concat(rules.map(rule => ({ ...rule, balanceAdvance: true })))
}

/** One hard floor for reading. Actual rhythm spacing varies continuously by row. */
export function scoreSpacingTiers(notation: 'numbered' | 'staff'): readonly ScoreSpacingTier[] {
  const gaps = scoreLayoutConfig[notation].noteGapCandidates, lyrics = scoreLayoutConfig.lyrics.pairGaps
  return [{ noteGap: gaps[0]!, lyricGap: lyrics[0]! }]
}

/** Continuous reading selects one logical width, with a shared display cap.
 * The comfortable mode magnifies the same notation by 640/600 at equal space. */
export function scoreContinuousReadingLayout(compact: boolean) {
  const { pageWidth } = scoreLayoutConfig
  return { width: compact ? pageWidth.middle : pageWidth.continuousComfortable, displayMaximum: pageWidth.maximum }
}

export function scoreReadingLayout(compact: boolean) {
  const { pageWidth } = scoreLayoutConfig
  return {
    fontCostRange: { minimum: pageWidth.minimum, maximum: pageWidth.maximum },
    pageCostWeight: scoreLayoutConfig.costWeights.extraPage[compact ? 'compact' : 'comfortable'],
    widthRange: { minimum: pageWidth.minimum, maximum: compact ? pageWidth.maximum : pageWidth.middle, step: pageWidth.readingStep },
    spacingTiers: { numbered: scoreSpacingTiers('numbered'), staff: scoreSpacingTiers('staff') },
  }
}

/** Both notations use the same M-based comfort band in scoring and endings. */
export function scoreHorizontalComfort(notation: 'numbered' | 'staff' = 'numbered') {
  const config = scoreLayoutConfig[notation], scale = notation === 'staff' ? scoreLayoutConfig.staff.space : 1
  const tight = config.noteGapCandidates[0]! * scale, reference = config.noteGapCandidates.at(-1)! * scale
  return { reference, tight, ...scoreLayoutConfig.spacing.horizontalComfort }
}

/** Validate compound rules once, shared by both notation adapters. */
export function validateScoreSpacingTiers(tiers: readonly ScoreSpacingTier[] | undefined, musicGaps: readonly number[]) {
  if (tiers && (!tiers.length || tiers.some(tier => !musicGaps.includes(tier.noteGap) || !Number.isFinite(tier.lyricGap) || tier.lyricGap < 0)))
    throw new Error('排版间距档位无效。')
}

/** Local clearance follows music size, independent of page stretching. */
export const scoreAttachmentGap = (_notation: 'numbered' | 'staff' = 'numbered'): number =>
  scoreLayoutConfig.numbered.music / scoreLayoutConfig.page.attachmentGapDivisor

/** Header block clearance is four H, with H = N / 6. */
export const scoreHeaderGap = (rowGap: number): number => rowGap * 2 / 3

/** Title ink is in page coordinates, credit rows are relative to their group.
 * Keep the group aligned unless a row actually needs vertical clearance. */
export function scoreHeaderCreditTop(titleBottom: number, title: readonly ScoreInk[], credits: readonly ScoreInk[], gap: number) {
  let top = titleBottom
  for (const row of credits) for (const line of title) {
    if (row.left < line.right && line.left < row.right)
      top = Math.max(top, line.bottom + gap - row.top)
  }
  return top
}

/** Inline section starts replace the ordinary core gap; no additive spacer. */
export const scoreSectionCoreGap = (_notation: 'numbered' | 'staff' = 'numbered'): number =>
  scoreLayoutConfig.numbered.music * 1.5

export const scoreMaximumCoreGap = (minimum: number): number => minimum * 1.1
export const scoreLyricGapScale = (minimum: number): number => minimum > 0
  ? Math.min(1, scoreVerticalSpacing().minimum / minimum) : 1

/** Lyrics start closer, but share the ordinary page stretch ceiling. */
export function interpolateScoreCoreGap(minimum: number, maximum: number, current: number, scale = 1): number {
  const start = minimum * scale
  return start === minimum ? current : maximum > minimum
    ? start + (current - minimum) / (maximum - minimum) * (maximum - start) : start
}

/** Navigation symbols share actual ink height across notation engines. */
export const scoreNavigationGlyphHeight = (): number => scoreLayoutConfig.numbered.music * .75

/** Actual ink heights for decorations with matching glyph semantics. */
const attachmentRatios: Readonly<Record<string, number>> = { str: .25, breath: .4, fermata: .3, tr: .5, prall: .275, hold: .05, brk: .3 }
export function scoreAttachmentHeight(name: string): number | undefined {
  const ratio = attachmentRatios[name]
  return ratio === undefined ? undefined : scoreLayoutConfig.numbered.music * ratio
}

/** Structural bar clearance is independent of the selected rhythm tier. */
export const scoreBarlineGap = (notation: 'numbered' | 'staff' = 'numbered'): number => notation === 'staff'
  ? scoreLayoutConfig.staff.space * 1.6 : scoreLayoutConfig.numbered.music / 2

/** Duration springs use quarter-note units in both notation engines. */
export function scoreRhythmicWeight(duration: number): number {
  return Math.sqrt(Math.max(.01, duration))
}

/** Directed pair clearance: quarter = 1; zero-time structural items = quarter.
 * The left share defaults to 75%; notation adapters may request equal shares.
 * Adapters supply duration curves; the default preserves numbered spacing.
 * Ink reservations stay independent of this minimum/stretch weight. */
export function scoreRhythmicGapWeight(left?: number, right?: number, groupRatio = 1, leftShare = .75, durationWeight = scoreRhythmicWeight): number {
  const a = durationWeight(left && left > 0 ? left : 1)
  const b = durationWeight(right && right > 0 ? right : 1)
  return a ** leftShare * b ** (1 - leftShare) * groupRatio
}

/** Inter-system policy follows M in both notations; measured glyphs retain
 * their notation-specific geometry, including the staff's independent S. */
export type ScoreVerticalSpacing = { minimum: number; comfortable: number; maximum: number; crowdingSpanRatio?: number }
export function scoreVerticalSpacing(_notation: 'numbered' | 'staff' = 'numbered'): ScoreVerticalSpacing {
  return { ...scoreLayoutConfig.spacing.vertical }
}

/** Continuous screen reading has no paper budget to trade against comfort. */
export function scoreDisplaySpacing(notation: 'numbered' | 'staff', paged: boolean): { coreGap?: number } {
  if (paged) return {}
  return { coreGap: scoreVerticalSpacing(notation).comfortable }
}
/** Both reading modes and the inverse cost proof share the same comfort target. */
export const scoreVerticalComfort = (spacing: ScoreVerticalSpacing): number =>
  spacing.comfortable

/** The physical span is independent of the vertical cost weight. */
export const scoreVerticalCostSpan = (spacing: ScoreVerticalSpacing): number =>
  (scoreVerticalComfort(spacing) - spacing.minimum) * (spacing.crowdingSpanRatio ?? scoreLayoutConfig.page.verticalCrowdingSpanRatio)

/** Crowding of the fitted shared row parameter; spacing above comfort is free. */
export function scoreVerticalCost(gap: number, spacing: ScoreVerticalSpacing): number {
  const comfortable = scoreVerticalComfort(spacing)
  if (comfortable <= spacing.minimum || spacing.maximum <= spacing.minimum) return 0
  return scoreLayoutConfig.costWeights.verticalCrowding * Math.max(0, (comfortable - gap) / scoreVerticalCostSpan(spacing)) ** 2
}

/** Minimum affordable gap for the same weighted quadratic used by pagination. */
export function scoreVerticalGapForBudget(budget: number, spacing: ScoreVerticalSpacing) {
  return scoreVerticalComfort(spacing) - Math.sqrt(budget / scoreLayoutConfig.costWeights.verticalCrowding) * scoreVerticalCostSpan(spacing)
}

/** Explicit pixel overrides still use the same row and collision policy. */
export function scoreFixedVerticalSpacing(gap: number): ScoreVerticalSpacing {
  return { minimum: gap, comfortable: gap, maximum: gap }
}

/** Labelled openings fit their ink; unlabelled continuations use a short hook. */
export function scoreVoltaLabelGeometry(height: number, notation: 'numbered' | 'staff', labelled = true) {
  if (!labelled) return { inset: 0, hook: scoreLayoutConfig.numbered.music / 4 }
  const style = scoreLayoutConfig[notation]
  const inset = Math.max(height * (style.voltaHookRatio - 1) / 2,
    style.voltaStroke / 2 + scoreLayoutConfig.page.symbolInnerGap)
  return { inset, hook: height + 2 * inset }
}
