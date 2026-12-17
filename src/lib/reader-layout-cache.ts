import type { NumberedLayoutPlan } from '@m3n/numbered-notation'
import type { StaffLayoutPlan } from '@m3n/score-renderer/staff-layout'
import { readerLayoutKey } from './reader-layout-key'
import type { ScoreRenderInput } from './render-score'
import { inflate } from './library-resources'

type NotationPlans = Record<'movable' | 'fixed', [NumberedLayoutPlan, NumberedLayoutPlan]>
  & { staff: [StaffLayoutPlan, StaffLayoutPlan] }
let catalog: Promise<Map<string, NotationPlans> | undefined> | undefined

async function readCatalog() {
  const { default: data } = await import('virtual:m3n-reader-layouts')
  if (!data) return
  const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0))
  const entries: [string, NotationPlans][] = JSON.parse(new TextDecoder().decode(await inflate(bytes)))
  return new Map(entries)
}

export async function lookupReaderLayout(options: ScoreRenderInput) {
  const { scoreDocument, notationMode = 'movable', compactLayout, transpose, tempoScale, includeBass, pageMargin,
    coreGap, width, autoWidth, naturalSpacing, paged, measureNumbers } = options
  if (typeof FontFace === 'undefined' || !globalThis.crypto?.subtle
    || !autoWidth || !paged || compactLayout === undefined || width !== undefined || naturalSpacing
    || (transpose ?? 0) !== 0 || (tempoScale ?? 1) !== 1 || includeBass === false || (pageMargin ?? 0) !== 0
    || coreGap !== undefined || measureNumbers !== true) return undefined
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(readerLayoutKey(scoreDocument)))
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    const plans = (await (catalog ??= readCatalog().catch(() => { catalog = undefined; return undefined })))?.get(key)
    if (!plans) return undefined
    const index = compactLayout ? 1 : 0
    return notationMode === 'staff' ? { notation: 'staff' as const, plan: plans.staff[index] }
      : { notation: 'numbered' as const, plan: plans[notationMode][index] }
  } catch { return undefined }
}
