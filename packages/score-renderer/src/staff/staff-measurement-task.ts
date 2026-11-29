import { type ScoreHeightEnvelope } from '@m3n/numbered-notation/layout'
import { prepareNumberedNotationFonts, type ScoreFontScope } from '@m3n/numbered-notation'
import type { ScoreDocument } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import type { StaffMeasure } from './staff-document.js'
import { createStaffMeasureMinimum } from './line-layout.js'
import { textMeasurer } from './layout-svg.js'
import { createStaffPreparation } from './staff-engine.js'
import type { StaffSystem } from './system-layout.js'

type ProjectionSettings = { fontScope?: ScoreFontScope; transpose?: number; includeBass?: boolean; tempoScale?: number; systemCjk?: boolean }
/** Created after font preparation for one immutable score and one selection task. */
export async function prepareStaffMeasurementTask(score: ScoreDocument, settings: ProjectionSettings = {}, signal?: AbortSignal) {
  await prepareNumberedNotationFonts(score, settings)
  signal?.throwIfAborted()
  const transpose = settings.transpose ?? 0, includeBass = settings.includeBass ?? true, tempoScale = settings.tempoScale ?? 1
  const document = projectStaffDocument(score, settings.transpose, settings.includeBass)
  document.measures = document.measures.map(m => ({ ...m, tempo: m.tempo * tempoScale }))
  const measure = textMeasurer(settings.systemCjk)
  const preparation = createStaffPreparation(document)
  const minimum = createStaffMeasureMinimum(document.hasBass, measure, preparation)
  // Complete measures and interned split spans are immutable within this
  // task. Their object identities avoid serializing every event per row.
  const proxyIdentities = new WeakMap<StaffMeasure, number>()
  let nextProxyIdentity = 0
  return {
    proxyIdentityFor(member: StaffMeasure) {
      let identity = proxyIdentities.get(member)
      if (identity === undefined) { identity = nextProxyIdentity++; proxyIdentities.set(member, identity) }
      return identity
    },
    proxyRows: new Map<string,{width:number;system:StaffSystem}>(),
    feasibilityWitnesses: new Map<number,{ends?:number[]}>(),
    lowerEnvelopes: new WeakMap<StaffMeasure, ScoreHeightEnvelope>(),
    fixedMusicExtents: new WeakMap<StaffMeasure, { top: number; bottom: number; directions: { width: number; height: number }[]; tuplets: { below: boolean; height: number }[] }>(),
    document, measure, preparation, minimum,
    assertCompatible(candidate: ScoreDocument, next: ProjectionSettings) {
      if (candidate !== score || (next.transpose ?? 0) !== transpose || (next.includeBass ?? true) !== includeBass || (next.tempoScale ?? 1) !== tempoScale || Boolean(next.systemCjk) !== Boolean(settings.systemCjk))
        throw new Error('五线谱测量任务不能跨乐谱或排版设置复用。')
    },
  }
}
export type StaffMeasurementTask = Awaited<ReturnType<typeof prepareStaffMeasurementTask>>
