import { prepareScoreSemantics, type ScoreSemantics, type ScoreDocument } from '@m3n/notation'
import { NumberedTextMeasurementCache, NumberedLayoutTask, renderSharedPreparedNumberedNotationScores, PreparedNumberedNotationScore, type NumberedLayoutPlan } from '@m3n/numbered-notation'
import { fitSharedScorePage, scoreVerticalSpacing } from '@m3n/numbered-notation/layout'
import { a4SourcePageHeight } from '@m3n/score-renderer/view'
import type { prepareStaffScore, StaffMeasurementTask } from '@m3n/score-renderer/staff'
import { measureNumberedWidth } from '@m3n/numbered-notation/width-measurement'
import type { WidthTimings } from '@m3n/numbered-notation/layout'
import { compareWidthMeasurements, isSafeWidthMeasurement, type WidthMeasurement } from '@m3n/numbered-notation/layout'
import type { NotationMode } from './renderer-settings'

export type ScorebookDisplaySettings = { notationMode: NotationMode; measureNumbers: boolean }
type StaffRender = Awaited<ReturnType<typeof prepareStaffScore>>
export type ScorebookCacheStats = { hits: number; misses: number; widthMisses: number; retainedRows: number; peakRows: number; finalLayoutMs: number; finalSvgMs: number }
export type PreparedBookScore = {
  renderPaged(): (string | SVGSVGElement)[] | Promise<(string | SVGSVGElement)[]>
  numbered?: PreparedNumberedNotationScore
  staff?: { document: ScoreDocument; task: StaffMeasurementTask }
}

// Keep this closure separate from measure(): no measured render/layout may be
// retained by the returned candidate. A whole book has thousands of candidates.
function deferredStaffScore(staff: typeof import('@m3n/score-renderer/staff'), document: ScoreDocument,
  task: StaffMeasurementTask, width: number, settings: ScorebookDisplaySettings, signal: AbortSignal,
  take: (document: ScoreDocument, width: number) => StaffRender | undefined, stats: ScorebookCacheStats): PreparedBookScore {
  return {
    staff: { document, task },
    async renderPaged() {
      signal.throwIfAborted()
      const started = performance.now()
      const render = take(document, width) ?? await staff.prepareStaffScore(document, { ...settings, width, interactive: false }, signal, task)
      render.pageCount(true)
      stats.finalLayoutMs += performance.now() - started
      const drawing = performance.now()
      const markup = render(true)
      stats.finalSvgMs += performance.now() - drawing
      return markup
    },
  }
}

// Candidate handles retain only inputs. The bounded winner store hands off a
// detached plan when packing selects that width; other widths rebuild exactly.
function deferredNumberedScore(document: ScoreDocument,
  settings: ConstructorParameters<typeof PreparedNumberedNotationScore>[1], signal: AbortSignal, takePlan: () => NumberedLayoutPlan | undefined, stats: ScorebookCacheStats): PreparedBookScore {
  let prepared: PreparedNumberedNotationScore | undefined
  const prepare = () => {
    signal.throwIfAborted()
    if (prepared) return prepared
    const started = performance.now()
    const plan = takePlan()
    prepared = plan ? PreparedNumberedNotationScore.fromPlan(document, settings, plan) : new PreparedNumberedNotationScore(document, settings)
    stats.finalLayoutMs += performance.now() - started
    return prepared
  }
  return {
    get numbered() { return prepare() },
    renderPaged: () => prepare().renderPaged(),
  }
}

/** Both book formats use the reader's measurement adapters and export primitives. */
export async function prepareScorebookRenderer(settings: ScorebookDisplaySettings, signal: AbortSignal, auditLayout: boolean) {
  // Only the current song needs cross-width preparations. Deferred winners
  // keep immutable inputs and shared text metrics, never a task holding every
  // measured song's geometry. Final engraving restores detached decisions when available.
  const numberedSettings = { fixedDo: settings.notationMode === 'fixed', measureNumbers: settings.measureNumbers,
    textMeasurementCache: new NumberedTextMeasurementCache(), layoutTask: new NumberedLayoutTask(), semantics: undefined as ScoreSemantics | undefined }
  let numberedDocument: ScoreDocument | undefined
  const staff = settings.notationMode === 'staff' ? await import('@m3n/score-renderer/staff') : undefined
  const staffMeasure = staff ? await import('@m3n/score-renderer/staff-measurement') : undefined
  const tasks = new Map<ScoreDocument, StaffMeasurementTask>()
  const cacheStats: ScorebookCacheStats = { hits: 0, misses: 0, widthMisses: 0, retainedRows: 0, peakRows: 0, finalLayoutMs: 0, finalSvgMs: 0 }
  const winners = new Map<ScoreDocument, { candidate: WidthMeasurement; render?: StaffRender; plan?: NumberedLayoutPlan }>()
  const sealed = new Set<ScoreDocument>()
  const take = (document: ScoreDocument, width: number) => {
    const saved = winners.get(document)
    if (!saved) { cacheStats.misses++; return }
    winners.delete(document); cacheStats.retainedRows -= saved.candidate.rows
    if (saved.candidate.width !== width) { cacheStats.widthMisses++; return }
    cacheStats.hits++
    return saved
  }
  const retain = (document: ScoreDocument, candidate: WidthMeasurement, value: { render?: StaffRender; plan?: NumberedLayoutPlan }) => {
    const previous = winners.get(document)?.candidate
    if (sealed.has(document) || !Number.isFinite(candidate.rows) || !isSafeWidthMeasurement(candidate)
      || previous && compareWidthMeasurements(candidate, previous) >= 0) return
    cacheStats.retainedRows += candidate.rows - (previous?.rows ?? 0)
    cacheStats.peakRows = Math.max(cacheStats.peakRows, cacheStats.retainedRows)
    winners.set(document, { candidate, ...value })
  }
  const takeRender = (document: ScoreDocument, width: number) => take(document, width)?.render
  const staffTask = async (document: ScoreDocument) => {
    let task = tasks.get(document)
    if (!task) { task = await staff!.prepareStaffMeasurementTask(document, {}, signal); tasks.set(document, task) }
    return task
  }
  return {
    cacheStats,
    seal(document: ScoreDocument) {
      sealed.add(document)
      if (numberedDocument === document) {
        numberedDocument = undefined
        numberedSettings.layoutTask = new NumberedLayoutTask()
        numberedSettings.semantics = undefined
      }
    },
    async measure(document: ScoreDocument, width: number): Promise<{ candidate: WidthMeasurement & { timings: WidthTimings }; prepared: PreparedBookScore }> {
      signal.throwIfAborted()
      if (!staff || !staffMeasure) {
        if (numberedDocument !== document) {
          numberedDocument = document
          numberedSettings.layoutTask = new NumberedLayoutTask()
          numberedSettings.semantics = prepareScoreSemantics(document)
        }
        const measured = measureNumberedWidth(document, width, { signal, auditLayout, settings: numberedSettings })
        const plan = measured.prepared.detachPlan?.()
        if (plan) retain(document, measured.candidate, { plan })
        return { candidate: measured.candidate, prepared: deferredNumberedScore(document, { ...numberedSettings, layoutTask: undefined, width, pageMargin: 0 }, signal, () => take(document, width)?.plan, cacheStats) }
      }
      const task = await staffTask(document)
      let render!: StaffRender
      const candidate = await staffMeasure.measureStaffWidth(document, width, { ...settings, interactive: false }, signal, { auditLayout, task, onPrepared(value) { render = value } })
      if (candidate.pageCount === 1) candidate.naturalHeight = render.continuousHeight()
      retain(document, candidate, { render })
      return { candidate, prepared: deferredStaffScore(staff, document, task, width, settings, signal, takeRender, cacheStats) }
    },
    async shared(scores: PreparedBookScore[], width: number) {
      if (!staff) return renderSharedPreparedNumberedNotationScores(scores.map(score => score.numbered!))
      const minimum = scoreVerticalSpacing('staff').minimum
      const capacity = a4SourcePageHeight(width)
      // Row engraving does not depend on the shared page's vertical gap.
      // Keep only this group's prepared rows while fitting scalar pagination.
      const pages = await Promise.all(scores.map(async score => {
        signal.throwIfAborted()
        const input = score.staff!
        return takeRender(input.document, width) ?? staff.prepareStaffScore(input.document, { ...settings, width, coreGap: minimum, interactive: false }, signal, input.task)
      }))
      const started = performance.now()
      const fitted = fitSharedScorePage(pages.map(render=>gap=>render.continuousHeight(gap)),capacity,scoreVerticalSpacing('staff'))
      cacheStats.finalLayoutMs += performance.now() - started
      const drawing = performance.now()
      const markup = pages.map(render => render(false, fitted.coreGap)[0]!)
      cacheStats.finalSvgMs += performance.now() - drawing
      return { ...fitted, markup }

    },
  }
}
