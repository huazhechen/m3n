import { prepareScoreSemantics, assertScoreSemantics, type ScoreSemantics, type ScoreDocument } from '@m3n/notation'
import { scoreDisplayDocument } from './score-display-document'
import { DEFAULT_SCORE_WIDTH, type NotationMode } from './renderer-settings'
import { wrapScorePagesIntoSheets } from '@m3n/score-renderer/view'
import { describeAccessibleScore } from './score-accessibility'
import { attachScoreReading, preserveScoreReading } from './score-reading-dom'
import { selectBestWidth, exactScoreWidthPolicy, scoreDisplaySpacing, type MeasureWidth, type PrepareWidthCandidate, type WidthMeasurement } from '@m3n/numbered-notation/layout'
import type { NumberedTextMeasurementCache, ScoreFontScope } from '@m3n/numbered-notation'

export type RenderPhase = 'loading-library' | 'loading-staff' | 'loading-fonts' | 'layout'
export type ScoreRenderInput = {
  semantics?: ScoreSemantics
  fontScope?: ScoreFontScope
  systemCjk?: boolean
  notationMode?: NotationMode
  transpose?: number
  tempoScale?: number
  includeBass?: boolean
  pageMargin?: number
  coreGap?: number
  scoreDocument: ScoreDocument
  width?: number
  autoWidth?: boolean
  paged: boolean
  measureNumbers?: boolean
  textMeasurementCache?: NumberedTextMeasurementCache
  sheetClass?: string
  signal?: AbortSignal
  onPhase?: (phase: RenderPhase) => void
}

const yieldToBrowser = () => new Promise<void>(resolve => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 50 })
  else setTimeout(resolve, 0)
})

// A phase update needs a paint before synchronous layout can occupy the main thread.
const yieldToPaint = () => new Promise<void>(resolve => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))
  else setTimeout(resolve, 0)
})

type WidthSearchSettings = Pick<ScoreRenderInput, 'semantics' | 'fontScope' | 'systemCjk' | 'notationMode' | 'transpose' | 'tempoScale' | 'includeBass' | 'pageMargin' | 'coreGap' | 'textMeasurementCache' | 'measureNumbers'>

async function selectNumberedScoreLayout(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  const { prepareNumberedNotationFonts, NumberedTextMeasurementCache, NumberedLayoutTask } = await import('@m3n/numbered-notation')
  const { measureNumberedWidth, prepareNumberedWidth } = await import('@m3n/numbered-notation/width-measurement')
  await prepareNumberedNotationFonts(scoreDocument, settings)
  const taskSettings = { ...settings, pageMargin: settings.pageMargin ?? 0, textMeasurementCache: settings.textMeasurementCache ?? new NumberedTextMeasurementCache(), layoutTask: new NumberedLayoutTask() }
  let current: import('@m3n/numbered-notation').PreparedNumberedNotationScore | undefined
  let winner: typeof current
  const onPrepared = (prepared: NonNullable<typeof current>) => { current = prepared }
  const width = await searchScoreWidth(
    (width, candidatePolicy) => measureNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }).candidate,
    (width, candidatePolicy) => prepareNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }),
    signal, () => { winner = current },
  )
  return { width, settings: taskSettings, prepared: winner }
}

export async function chooseNumberedScoreWidth(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  return (await selectNumberedScoreLayout(scoreDocument, settings, signal)).width
}

async function selectStaffScoreLayout(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  const { prepareStaffMeasurementTask } = await loadStaffResources()
  const task = await prepareStaffMeasurementTask(scoreDocument, settings, signal)
  const { measureStaffWidth, prepareStaffWidth } = await import('@m3n/score-renderer/staff-measurement')
  let current: Awaited<ReturnType<typeof import('@m3n/score-renderer/staff')['prepareStaffScore']>> | undefined
  let winner: typeof current
  const onPrepared = (render: NonNullable<typeof current>) => { current = render }
  const width = await searchScoreWidth(
    (width, candidatePolicy) => measureStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
    (width, candidatePolicy) => prepareStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
    signal, () => { winner = current },
  )
  return { width, task, render: winner }
}

export async function chooseStaffScoreWidth(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  return (await selectStaffScoreLayout(scoreDocument, settings, signal)).width
}

/** Keep scheduling and cancellation identical for both notation adapters. */
async function searchScoreWidth(measure: MeasureWidth, prepare: PrepareWidthCandidate, signal?: AbortSignal, onBest?: (measurement: WidthMeasurement) => void) {
  const yieldForCandidate = async () => {
    await yieldToBrowser()
    signal?.throwIfAborted()
  }
  const { best } = await selectBestWidth(async (width, policy) => {
    await yieldForCandidate()
    return measure(width, policy)
  }, {
    signal, onBest, prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async (width, policy) => {
      await yieldForCandidate()
      const plan = await prepare(width, policy)
      return { ...plan, complete: async completionPolicy => {
        await yieldForCandidate()
        return plan.complete(completionPolicy)
      } }
    },
  })
  return best.width
}

/** Screen and PNG downloads share the selected notation and settings. */
export type ScoreDisplaySettings = Pick<ScoreRenderInput, 'fontScope' | 'width' | 'paged' | 'notationMode' | 'measureNumbers' | 'transpose' | 'tempoScale' | 'coreGap'> & { width: number; showLyrics?: boolean }

function displaySpacing(settings: Pick<ScoreRenderInput, 'notationMode' | 'paged' | 'coreGap'>) {
  const defaults = scoreDisplaySpacing(settings.notationMode === 'staff' ? 'staff' : 'numbered', settings.paged)
  return { coreGap: settings.coreGap ?? defaults.coreGap }
}

let staffResourcesReady = false
let staffResourcesRequest: Promise<typeof import('@m3n/score-renderer/staff')> | undefined
function loadStaffResources(onPhase?: ScoreRenderInput['onPhase']) {
  if (!staffResourcesReady) onPhase?.('loading-staff')
  staffResourcesRequest ??= (async () => {
    const renderer = await import('@m3n/score-renderer/staff')
    staffResourcesReady = true
    return renderer
  })().catch(error => { staffResourcesRequest = undefined; throw error })
  return staffResourcesRequest
}

function prepareStaffResources() {
  return Promise.all([loadStaffResources(), import('@m3n/score-renderer/staff-measurement')])
}

/** Prepare both notations early without making numbered display wait for staff. */
export async function prepareScoreRendering(notationMode: NotationMode = 'movable') {
  const staff = prepareStaffResources()
  const selected = notationMode === 'staff' ? staff : Promise.all([import('@m3n/numbered-notation'), import('@m3n/numbered-notation/width-measurement')])
  if (notationMode !== 'staff') void staff.catch(() => {})
  await Promise.all([
    import('@m3n/numbered-notation/fonts').then(fonts => fonts.prepareNumberedNotationFonts(undefined, { systemCjk: true })),
    selected,
  ])
}

/** PNG uses the reader's system fonts and current width, as one continuous score. */
export async function renderScoreImage(scoreDocument: ScoreDocument, settings: ScoreDisplaySettings, signal: AbortSignal) {
  const spacing = displaySpacing(settings)
  scoreDocument = scoreDisplayDocument(scoreDocument, settings.showLyrics !== false)
  signal.throwIfAborted()
  const { prepareNumberedNotationFonts } = await import('@m3n/numbered-notation/fonts')
  await prepareNumberedNotationFonts(scoreDocument, { systemCjk: true })
  signal.throwIfAborted()
  if (settings.notationMode === 'staff') {
    const { prepareStaffScore } = await loadStaffResources()
    const render = await prepareStaffScore(scoreDocument, { ...settings, ...spacing, systemCjk: true, interactive: false }, signal)
    return render(false)
  }
  const { PreparedNumberedNotationScore, NumberedNotationScore } = await import('@m3n/numbered-notation')
  signal.throwIfAborted()
  const options = { ...settings, ...spacing, systemCjk: true, pageMargin: 0 }
  const markup = settings.paged
    ? new PreparedNumberedNotationScore(scoreDocument, options).renderContinuous(spacing.coreGap)
    : NumberedNotationScore.create(scoreDocument).render({ ...options, paged: false })
  const host = document.createElement('div')
  host.innerHTML = markup.join('')
  return [...host.querySelectorAll<SVGSVGElement>(':scope > svg')]
}

export async function renderScoreInto(target: HTMLElement, input: ScoreRenderInput) {
  input = { ...input, ...displaySpacing(input), semantics: input.semantics ?? prepareScoreSemantics(input.scoreDocument) }
  assertScoreSemantics(input.scoreDocument, input.semantics)
  const check = () => input.signal?.throwIfAborted()
  check()
  if (input.autoWidth) delete target.dataset.selectedWidth
  const publish = (pages: SVGSVGElement[] | string, width: number, message = '') => {
    check()
    const restoreReading = preserveScoreReading(target, input.scoreDocument)
    if (typeof pages === 'string') target.innerHTML = pages
    else target.replaceChildren(...pages)
    for (const page of target.querySelectorAll<SVGSVGElement>('svg')) if (input.fontScope) page.dataset.m3nFontScope = input.fontScope
    if (input.paged && input.sheetClass) wrapScorePagesIntoSheets(target, input.sheetClass)
    attachScoreReading(target, describeAccessibleScore(input.scoreDocument, { ...input, forDisplay: true }))
    restoreReading()
    if (input.autoWidth) target.dataset.selectedWidth = String(width)
    return { message, width }
  }
  // Also cover editors and embedded scores that do not use reader-route preparation.
  if (input.notationMode !== 'staff') void prepareStaffResources().catch(() => {})
  input.onPhase?.('loading-library')
  const fonts = async () => {
    const { prepareNumberedNotationFonts } = await import('@m3n/numbered-notation/fonts')
    check(); input.onPhase?.('loading-fonts')
    await prepareNumberedNotationFonts(input.scoreDocument, input)
  }
  if (input.notationMode === 'staff') {
    const [{ prepareStaffScore }] = await Promise.all([loadStaffResources(input.onPhase), fonts()])
    check(); input.onPhase?.('layout')
    await yieldToPaint()
    check()
    const selection = input.autoWidth ? await selectStaffScoreLayout(input.scoreDocument, input, input.signal) : undefined
    const width = selection?.width ?? input.width ?? DEFAULT_SCORE_WIDTH
    check()
    const render = selection?.render ?? await prepareStaffScore(input.scoreDocument, { ...input, width }, input.signal, selection?.task)
    const pages = render(input.paged)
    return publish(pages, width)
  }
  const [{ NumberedNotationScore, NumberedTextMeasurementCache }] = await Promise.all([
    import('@m3n/numbered-notation'), fonts(),
  ])
  check(); input.onPhase?.('layout')
  await yieldToPaint()
  check()
  // Paper margins and image framing belong to the outer container.
  const textMeasurementCache = input.textMeasurementCache ?? new NumberedTextMeasurementCache()
  const selection = input.autoWidth
    ? await selectNumberedScoreLayout(input.scoreDocument, { ...input, textMeasurementCache }, input.signal)
    : undefined
  const width = selection?.width ?? input.width ?? DEFAULT_SCORE_WIDTH
  check()
  const score = NumberedNotationScore.create(input.scoreDocument)
  const markup = (selection?.prepared ? input.paged ? selection.prepared.renderPaged(input.coreGap) : selection.prepared.renderContinuous(input.coreGap) : score.render({ width, systemCjk: input.systemCjk, paged: input.paged, includeBass: input.includeBass, measureNumbers: input.measureNumbers, transpose: input.transpose, tempoScale: input.tempoScale, pageMargin: input.pageMargin ?? 0, coreGap: input.coreGap, semantics: input.semantics, textMeasurementCache, layoutTask: selection?.settings.layoutTask })).join('')
  return publish(markup, width, [...new Set(score.diagnostics.filter(item => item.code.startsWith('NUMBERED_')).map(item => item.message))].join('；'))
}
