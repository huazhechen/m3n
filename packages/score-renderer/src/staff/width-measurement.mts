import type { ScoreDocument } from '@m3n/notation'
import type { StaffMeasurementTask } from './staff-score.js'
import type { prepareStaffLayout } from './staff-layout.js'
import type { ScoreWidthCandidatePolicy, WidthMeasurement, PreparedWidthCandidate } from '@m3n/numbered-notation/layout'
type StaffRender = Awaited<ReturnType<typeof prepareStaffScore>>
type StaffSettings = Omit<Parameters<typeof prepareStaffScore>[1], 'width'>
type StaffLayout = Awaited<ReturnType<typeof prepareStaffLayout>>
type StaffWidthOptions<Layout extends StaffLayout | StaffRender = StaffRender> = {
  auditLayout?: boolean; task?: StaffMeasurementTask; onPrepared?: (render: Layout) => void
  candidatePolicy?: ScoreWidthCandidatePolicy; preparedRender?: Layout
  prepareLayout?: (score: ScoreDocument, settings: StaffSettings, signal?: { throwIfAborted(): void }, task?: StaffMeasurementTask) => Promise<Layout>
}
import { withScoreWidthCandidatePolicy, scoreVerticalSpacing, WidthSearchPruned } from '@m3n/numbered-notation/layout'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { prepareStaffScore } from '@m3n/score-renderer/staff'
import { a4SourcePageHeight } from '../score-export.js'
import { auditStaffInkCollisions, auditStaffSystemCollisions, staffInkBounds } from './ink-audit.mjs'

/** Staff-specific geometry adapter; width enumeration, safety filtering and
 * ranking belong to the same policy used for numbered notation. */
export async function prepareStaffWidth<Layout extends StaffLayout | StaffRender = StaffRender>(score: ScoreDocument, width: number, settings: StaffSettings = {}, signal?: { throwIfAborted(): void }, { task, candidatePolicy, onPrepared, prepareLayout }: StaffWidthOptions<Layout> = {}): Promise<PreparedWidthCandidate> {
  const preparedRender = await (prepareLayout ?? prepareStaffScore)(score, { ...settings, width }, signal, task) as Layout
  const metadata = withScoreWidthCandidatePolicy(candidatePolicy, () => preparedRender.prepareMeasurement())
  return { pilotOccupancy: metadata.pilotOccupancy, rowCount: metadata.rowCount, horizontalLowerBound: metadata.horizontalLowerBound, lowerBound: () => withScoreWidthCandidatePolicy(candidatePolicy, () => metadata.lowerBound),
    complete: policy => measureStaffWidth(score, width, settings, signal, { task, candidatePolicy: policy, preparedRender, onPrepared }) }
}

export async function measureStaffWidth<Layout extends StaffLayout | StaffRender = StaffRender>(score: ScoreDocument, width: number, settings: StaffSettings = {}, signal?: { throwIfAborted(): void }, { auditLayout = false, task, onPrepared, candidatePolicy, preparedRender, prepareLayout }: StaffWidthOptions<Layout> = {}): Promise<WidthMeasurement & { timings: Record<string, number> }> {
  const started = performance.now(), timings: Record<string, number> = {}
  const render = preparedRender ?? await (prepareLayout ?? prepareStaffScore)(score, { ...settings, width }, signal, task) as Layout
  onPrepared?.(render)
  let measured
  try {
    measured = withScoreWidthCandidatePolicy(candidatePolicy, () => {
      // Font preparation above may yield; only numeric engraving holds a policy.
      const info = auditLayout ? render.layoutInfo() : render.measurementInfo()
      return { info, pageCount: render.pageCount(true) }
    })
  } catch (error) {
    if (error instanceof WidthSearchPruned) {
      const layoutMs = performance.now() - started
      error.timings = { ...error.timings, layoutMs, totalMs: layoutMs }
    }
    throw error
  }
  const { info, pageCount } = measured
  timings.layoutMs = performance.now() - started
  if (!auditLayout) {
    timings.totalMs = performance.now() - started
    return { width, minimumSpacing: info.minimumSpacing, minimumRowGap: scoreVerticalSpacing('staff').minimum, pageCount, rows: 'rows' in info ? info.rows : info.lines.length, outside: [], overlaps: [], ...info.quality, timings }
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
    if (pages.some(page => typeof page === 'string')) throw new Error('Staff ink audits require the browser renderer.')
    const elements = pages as SVGSVGElement[]
    host.replaceChildren(...elements)
    await document.fonts.ready
    signal?.throwIfAborted()
    timings.svgMountMs = performance.now() - stage
    stage = performance.now()
    elements.forEach((svg, index) => {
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
    return { width, minimumSpacing: info.minimumSpacing, minimumRowGap: scoreVerticalSpacing('staff').minimum, pageCount, rows: 'lines' in info ? info.lines.length : info.rows, outside, overlaps,
      ...info.quality, timings }
  } finally { host.remove() }
}
