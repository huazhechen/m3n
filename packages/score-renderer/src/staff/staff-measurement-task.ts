import { type ScoreHeightEnvelope } from '@m3n/numbered-notation/layout'
import { prepareNumberedNotationFonts } from '@m3n/numbered-notation'
import { prepareScoreSemantics, type ScoreSemantics, type ScoreDocument } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import type { StaffMeasure } from './staff-document.js'
import { createStaffMeasureMinimum } from './line-layout.js'
import { textMeasurer, type MeasureText } from './layout-svg.js'
import { createStaffPreparation } from './staff-engine.js'

export type StaffMeasurementPlatform = {
  prepareFonts(score: ScoreDocument, settings: { systemCjk?: boolean }): Promise<void>
  textMeasurer(systemCjk?: boolean): MeasureText
}
const browserPlatform: StaffMeasurementPlatform = { prepareFonts: () => prepareNumberedNotationFonts(), textMeasurer }
type ProjectionSettings = { linearStaffComfort?: boolean; measurementPlatform?: StaffMeasurementPlatform; semantics?: ScoreSemantics; transpose?: number; includeBass?: boolean; tempoScale?: number; systemCjk?: boolean; minimumLyricGap?: number }
/** Created after font preparation for one immutable score and one selection task. */
export async function prepareStaffMeasurementTask(score: ScoreDocument, settings: ProjectionSettings = {}, signal?: { throwIfAborted(): void }) {
  const platform = settings.measurementPlatform ?? browserPlatform
  await platform.prepareFonts(score, settings)
  signal?.throwIfAborted()
  return createStaffMeasurementTask(score, settings)
}

function createStaffTaskGeometry(document: ReturnType<typeof projectStaffDocument>, measure: MeasureText, minimumLyricGap: number, linearStaffComfort: boolean) {
  const preparation = createStaffPreparation(document, minimumLyricGap, linearStaffComfort)
  const minimum = createStaffMeasureMinimum(document.hasBass, measure, preparation)
  // Complete measures and split spans have stable identities within one task.
  const memberIdentities = new WeakMap<StaffMeasure, number>()
  let nextIdentity = 0
  return {
    memberIdentityFor(member: StaffMeasure) {
      let identity = memberIdentities.get(member)
      if (identity === undefined) { identity = nextIdentity++; memberIdentities.set(member, identity) }
      return identity
    },
    lowerEnvelopes: new WeakMap<StaffMeasure, ScoreHeightEnvelope>(),
    fixedMusicExtents: new WeakMap<StaffMeasure, { top: number; bottom: number; directions: { width: number; height: number }[]; tuplets: { below: boolean; height: number }[] }>(),
    document, measure, preparation, minimum,
  }
}

export type StaffMeasurementTask = ReturnType<typeof createStaffTaskGeometry> & {
  forLyricGap(minimumLyricGap: number): StaffMeasurementTask
  assertCompatible(candidate: ScoreDocument, settings: ProjectionSettings): void
}

/** Fonts must be prepared before synchronous layout, including native beforeprint. */
export function createStaffMeasurementTask(score: ScoreDocument, settings: ProjectionSettings = {}): StaffMeasurementTask {
  const platform = settings.measurementPlatform ?? browserPlatform
  const linearStaffComfort = settings.linearStaffComfort ?? false
  const transpose = settings.transpose ?? 0, includeBass = settings.includeBass ?? true, tempoScale = settings.tempoScale ?? 1
  const document = projectStaffDocument(score, settings.transpose, settings.includeBass, settings.semantics ?? prepareScoreSemantics(score))
  document.measures = document.measures.map(m => ({ ...m, tempo: m.tempo * tempoScale }))
  const measure = platform.textMeasurer(settings.systemCjk)
  const variants = new Map<number, StaffMeasurementTask>()
  const forLyricGap = (minimumLyricGap: number): StaffMeasurementTask => {
    const cached = variants.get(minimumLyricGap)
    if (cached) return cached
    const task: StaffMeasurementTask = {
      ...createStaffTaskGeometry(document, measure, minimumLyricGap, linearStaffComfort), forLyricGap,
      assertCompatible(candidate, next) {
        if (candidate !== score || (next.linearStaffComfort ?? false) !== linearStaffComfort || next.measurementPlatform !== settings.measurementPlatform || (next.transpose ?? 0) !== transpose || (next.includeBass ?? true) !== includeBass || (next.tempoScale ?? 1) !== tempoScale || Boolean(next.systemCjk) !== Boolean(settings.systemCjk) || (next.minimumLyricGap ?? 0) !== minimumLyricGap)
          throw new Error('五线谱测量任务不能跨乐谱或排版设置复用。')
      },
    }
    variants.set(minimumLyricGap, task)
    return task
  }
  return forLyricGap(settings.minimumLyricGap ?? 0)
}
