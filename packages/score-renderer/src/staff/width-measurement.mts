import type { ScoreDocument } from '@m3n/notation'
import type { StaffMeasurementTask } from './staff-score.js'
import type { ScoreWidthCandidatePolicy, WidthMeasurement, PreparedWidthCandidate } from '@m3n/numbered-notation/layout'
type StaffRender = Awaited<ReturnType<typeof prepareStaffScore>>
type StaffSettings = Omit<Parameters<typeof prepareStaffScore>[1], 'width'>
type StaffWidthOptions = {
  auditLayout?: boolean; task?: StaffMeasurementTask; onPrepared?: (render: StaffRender) => void
  minimumQuality?: number; maximumPageCount?: number; candidatePolicy?: ScoreWidthCandidatePolicy; preparedRender?: StaffRender
}
import { withScoreWidthCandidatePolicy, scoreVerticalSpacing } from '@m3n/numbered-notation/layout'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { prepareStaffScore } from '@m3n/score-renderer/staff'
import { a4SourcePageHeight } from '@m3n/score-renderer'
import { auditStaffInkCollisions, auditStaffSystemCollisions, staffInkBounds } from './ink-audit.mjs'
import { WidthSearchPruned } from '@m3n/numbered-notation/layout'

/** Staff-specific geometry adapter; width enumeration, safety filtering and
 * ranking belong to the same policy used for numbered notation. */
export async function prepareStaffWidth(score: ScoreDocument, width: number, settings: StaffSettings = {}, signal?: AbortSignal, { task, candidatePolicy }: StaffWidthOptions = {}): Promise<PreparedWidthCandidate> {
  const preparedRender = await prepareStaffScore(score, { ...settings, width }, signal, task)
  const metadata = withScoreWidthCandidatePolicy(candidatePolicy, () => preparedRender.prepareMeasurement())
  return { rowCount: metadata.rowCount, horizontalLowerBound: metadata.horizontalLowerBound, lowerBound: () => metadata.lowerBound,
    complete: policy => measureStaffWidth(score, width, settings, signal, { task, candidatePolicy: policy, preparedRender }) }
}

export async function measureStaffWidth(score: ScoreDocument, width: number, settings: StaffSettings = {}, signal?: AbortSignal, { auditLayout = false, task, onPrepared, minimumQuality, maximumPageCount = 1, candidatePolicy, preparedRender }: StaffWidthOptions = {}): Promise<WidthMeasurement & { timings: Record<string, number> }> {
  const started = performance.now(), timings: Record<string, number> = {}
  const render = preparedRender ?? await prepareStaffScore(score, { ...settings, width }, signal, task)
  onPrepared?.(render)
  let measured
  try { measured=withScoreWidthCandidatePolicy(candidatePolicy,()=>{
    // Font preparation above may yield; only numeric engraving holds a policy.
    if (!auditLayout && minimumQuality !== undefined && !render.canBeatPageQuality(maximumPageCount, minimumQuality)) throw new WidthSearchPruned()
    const info=auditLayout ? render.layoutInfo() : render.measurementInfo()
    const pageCount=render.pageCount(true)
    return {info,pageCount}
  })
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'M3N_WIDTH_QUALITY_PRUNED') throw new WidthSearchPruned()
    throw error
  }
  const {info,pageCount}=measured
  timings.layoutMs = performance.now() - started
  if (!auditLayout) {
    timings.totalMs = performance.now() - started
    return { width, minimumRowGap: scoreVerticalSpacing('staff').minimum, pageCount, rows: 'rows' in info ? info.rows : info.lines.length, outside: [], overlaps: [], ...info.quality, timings }
  }
  let stage = performance.now()
  const pages = render(true)
  timings.svgRenderMs = performance.now() - stage
  if (pages.length !== pageCount || !pageCount) throw new Error('Staff pagination mismatch')
  const host = document.createElement('div')
  host.style.cssText = `position:absolute;left:${scoreLayoutConfig.rendering.auditOffscreenPosition}px;top:0`
  document.body.append(host)
  const outside: unknown[] = [], overlaps: unknown[] = []
  try {
    stage = performance.now()
    host.replaceChildren(...pages)
    await document.fonts.ready
    signal?.throwIfAborted()
    timings.svgMountMs = performance.now() - stage
    stage = performance.now()
    pages.forEach((svg, index) => {
      const box = svg.viewBox.baseVal, ink = staffInkBounds(svg)
      if (![box.width, box.height, ink.x, ink.y, ink.width, ink.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) throw new Error('Invalid staff SVG geometry')
      for (const [row, system] of [...svg.querySelectorAll<SVGGElement>('g.system')].entries())
        for (const collision of auditStaffInkCollisions(system).collisions) overlaps.push({ page: index + 1, row: row + 1, ...collision })
      for (const collision of auditStaffSystemCollisions(svg).collisions) overlaps.push({ page: index + 1, betweenSystems: true, ...collision })
      const tolerance = (box.width / width) * 2
      if (ink.x < -tolerance || ink.y < -tolerance || ink.x + ink.width > box.width + tolerance || ink.y + ink.height > box.height + tolerance || Number(svg.getAttribute('height')) > a4SourcePageHeight(width) + 2)
        outside.push({ page: index + 1, viewBox: [box.width, box.height], ink: [ink.x, ink.y, ink.width, ink.height], height: Number(svg.getAttribute('height')) })
    })
    timings.geometryMs = performance.now() - stage
    timings.totalMs = performance.now() - started
    return { width, minimumRowGap: scoreVerticalSpacing('staff').minimum, pageCount, rows: 'lines' in info ? info.lines.length : info.rows, outside, overlaps,
      ...info.quality, timings }
  } finally { host.remove() }
}
