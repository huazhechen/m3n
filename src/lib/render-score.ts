import { prepareScoreFonts } from './score-fonts'
import { loadStaffResources, prepareStaffView } from './staff-view'
import { DEFAULT_PREFERRED_WIDTH, assertScoreSemantics, prepareScoreSemantics, type ScoreSemantics, type ScoreDocument } from '@m3n/notation'
import { selectScoreLayout } from './select-score-layout'
import { scoreDisplayDocument } from './score-display-document'
import { lookupReaderWidth } from './reader-layout-cache'
import { withScoreWidthCandidatePolicy, scoreDisplaySpacing, scoreReadingLayout } from '@m3n/numbered-notation/layout'
import { wrapScorePagesIntoSheets } from '@m3n/score-renderer/view'
import { describeAccessibleScore, type AccessibleScore } from './score-accessibility'
import { attachScoreReading, preserveScoreReading } from './score-reading-dom'
import type { NumberedTextMeasurementCache } from '@m3n/numbered-notation'
import type { NotationMode } from './renderer-settings'

export type RenderPhase = 'loading-library' | 'loading-staff' | 'loading-fonts' | 'layout'
export type ScoreRenderInput = {
  accessibleText?: AccessibleScore
  semantics?: ScoreSemantics
  notationMode?: NotationMode
  transpose?: number
  tempoScale?: number
  includeBass?: boolean
  pageMargin?: number
  coreGap?: number
  scoreDocument: ScoreDocument
  width?: number
  autoWidth?: boolean
  naturalSpacing?: boolean
  compactLayout?: boolean
  paged: boolean
  measureNumbers?: boolean
  textMeasurementCache?: NumberedTextMeasurementCache
  sheetClass?: string
  signal?: AbortSignal
  onPhase?: (phase: RenderPhase) => void
}

function yieldToBrowser(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return new Promise(resolve => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 50 })
    else setTimeout(resolve, 0)
  })
}

// A phase update needs a paint before synchronous layout can occupy the main thread.
const yieldToPaint = () => new Promise<void>(resolve => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0))
  else setTimeout(resolve, 0)
})

function displaySpacing(settings: Pick<ScoreRenderInput, 'notationMode' | 'paged' | 'coreGap' | 'compactLayout'>) {
  const notation = settings.notationMode === 'staff' ? 'staff' : 'numbered'
  const defaults = scoreDisplaySpacing(notation, settings.paged)
  return { coreGap: settings.coreGap ?? defaults.coreGap }
}

/** Mode scoring applies equally to automatic search and fixed-width output. */
function readingLayout(settings: Pick<ScoreRenderInput, 'compactLayout'>) {
  if (settings.compactLayout === undefined) return undefined
  return scoreReadingLayout(settings.compactLayout)
}

function readingPolicy(settings: Pick<ScoreRenderInput, 'compactLayout'>) {
  const reading = readingLayout(settings)
  return reading && { pageCostWeight: reading.pageCostWeight, fontCostRange: reading.fontCostRange }
}

function withReadingLayout<T>(settings: Pick<ScoreRenderInput, 'compactLayout'>, render: () => T): T {
  return withScoreWidthCandidatePolicy(readingPolicy(settings), render)
}

type WidthSearchSettings = Pick<ScoreRenderInput, 'semantics' | 'notationMode' | 'transpose' | 'tempoScale' | 'includeBass' | 'pageMargin' | 'coreGap' | 'textMeasurementCache' | 'measureNumbers' | 'compactLayout'> & ReturnType<typeof displaySpacing> & { systemCjk: boolean }

async function selectNumberedScoreLayout(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  const { NumberedTextMeasurementCache, NumberedLayoutTask } = await import('@m3n/numbered-notation')
  const { measureNumberedWidth, prepareNumberedWidth } = await import('@m3n/numbered-notation/width-measurement')
  const taskSettings = { ...settings, fixedDo: settings.notationMode === 'fixed', pageMargin: settings.pageMargin ?? 0, textMeasurementCache: settings.textMeasurementCache ?? new NumberedTextMeasurementCache(), layoutTask: new NumberedLayoutTask() }
  const selection = await selectScoreLayout<import('@m3n/numbered-notation').PreparedNumberedNotationScore>({
    measure: (width, candidatePolicy, onPrepared) => measureNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }).candidate,
    prepare: (width, candidatePolicy, onPrepared) => prepareNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }),
  }, signal, readingLayout(settings), yieldToBrowser)
  return { ...selection, settings: taskSettings }
}

async function selectStaffScoreLayout(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  const { prepareStaffMeasurementTask } = await loadStaffResources()
  const task = await prepareStaffMeasurementTask(scoreDocument, settings, signal)
  const { measureStaffWidth, prepareStaffWidth } = await import('@m3n/score-renderer/staff-measurement')
  const selection = await selectScoreLayout<Awaited<ReturnType<typeof import('@m3n/score-renderer/staff')['prepareStaffScore']>>>({
    measure: (width, candidatePolicy, onPrepared) => measureStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
    prepare: (width, candidatePolicy, onPrepared) => prepareStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
  }, signal, readingLayout(settings), yieldToBrowser)
  return { width: selection.width, task, render: selection.prepared }
}

/** Screen and PNG downloads share the selected notation and settings. */
export type ScoreDisplaySettings = Pick<ScoreRenderInput, 'width' | 'paged' | 'notationMode' | 'measureNumbers' | 'transpose' | 'tempoScale' | 'coreGap' | 'compactLayout'> & { width: number; showLyrics?: boolean }

function prepareNotationResources(staff: boolean) {
  return staff
    ? Promise.all([loadStaffResources(), import('@m3n/score-renderer/staff-measurement')])
    : Promise.all([import('@m3n/numbered-notation'), import('@m3n/numbered-notation/width-measurement')])
}

export async function prepareScoreRendering(notationMode: NotationMode = 'movable') {
  await Promise.all([
    prepareScoreFonts(),
    prepareNotationResources(notationMode === 'staff'),
  ])
}

const scheduledNotations = new Set<boolean>()
function prefetchAlternateNotation(notationMode: NotationMode | undefined) {
  const staff = notationMode !== 'staff'
  if (scheduledNotations.has(staff)) return
  scheduledNotations.add(staff)
  const load = () => {
    void prepareNotationResources(staff).catch(() => { scheduledNotations.delete(staff) })
  }
  void yieldToPaint().then(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 300 })
    else setTimeout(load, 0)
  })
}

/** PNG uses the reader's shared fonts and current width, as one continuous score. */
export async function renderScoreImage(scoreDocument: ScoreDocument, settings: ScoreDisplaySettings, signal: AbortSignal) {
  const spacing = displaySpacing(settings)
  scoreDocument = scoreDisplayDocument(scoreDocument, settings.showLyrics !== false)
  signal.throwIfAborted()
  await prepareScoreFonts()
  signal.throwIfAborted()
  if (settings.notationMode === 'staff') {
    const { prepareStaffScore } = await loadStaffResources()
    const render = await prepareStaffScore(scoreDocument, { ...settings, ...spacing, systemCjk: false, interactive: false }, signal)
    return withReadingLayout(settings, () => render(false))
  }
  const { PreparedNumberedNotationScore, NumberedNotationScore } = await import('@m3n/numbered-notation')
  signal.throwIfAborted()
  const options = { ...settings, ...spacing, fixedDo: settings.notationMode === 'fixed', systemCjk: false, pageMargin: 0 }
  const markup = withReadingLayout(settings, () => settings.paged
    ? new PreparedNumberedNotationScore(scoreDocument, options).renderContinuous(spacing.coreGap)
    : NumberedNotationScore.create(scoreDocument).render({ ...options, paged: false }))
  const host = document.createElement('div')
  host.innerHTML = markup.join('')
  return [...host.querySelectorAll<SVGSVGElement>(':scope > svg')]
}

type ReaderPages = SVGSVGElement[] | string

export async function renderScoreInto(target: HTMLElement, options: ScoreRenderInput) {
  const semantics = options.semantics ?? prepareScoreSemantics(options.scoreDocument)
  assertScoreSemantics(options.scoreDocument, semantics)
  const input = { ...options, ...displaySpacing(options), semantics, systemCjk: false }
  const check = () => input.signal?.throwIfAborted()
  check()
  if (input.autoWidth) delete target.dataset.selectedWidth
  input.onPhase?.('loading-library')
  const fonts = async () => {
    check()
    await prepareScoreFonts(() => { check(); input.onPhase?.('loading-fonts') })
  }
  const preferredWidth = input.width ?? DEFAULT_PREFERRED_WIDTH
  const autoWidth = input.autoWidth ?? false
  let render: () => Promise<{ pages: ReaderPages; width: number; message?: string }>
  if (input.notationMode === 'staff') {
    await Promise.all([loadStaffResources(input.onPhase), fonts()])
    render = async () => {
      const savedWidth = await lookupReaderWidth(input)
      if (savedWidth !== undefined) {
        try {
          const draw = await prepareStaffView(input.scoreDocument, { ...input, width: savedWidth }, { signal: input.signal })
          return { pages: withScoreWidthCandidatePolicy({ ...readingPolicy(input), geometryKey: {} }, () => draw(true)), width: savedWidth }
        } catch { check() }
      }
      const selection = autoWidth ? await selectStaffScoreLayout(input.scoreDocument, input, input.signal) : undefined
      const width = selection?.width ?? preferredWidth
      check()
      const draw = await prepareStaffView(input.scoreDocument, { ...input, width }, { signal: input.signal, task: selection?.task, prepared: selection?.render })
      return { pages: withScoreWidthCandidatePolicy({ ...readingPolicy(input), geometryKey: {} }, () => draw(input.paged)), width }
    }
  } else {
    const [{ NumberedNotationScore, NumberedTextMeasurementCache, NumberedLayoutTask }] = await Promise.all([
      import('@m3n/numbered-notation'), fonts(),
    ])
    render = async () => {
      const textMeasurementCache = input.textMeasurementCache ?? new NumberedTextMeasurementCache()
      const savedWidth = await lookupReaderWidth(input)
      const settings = { ...input, fixedDo: input.notationMode === 'fixed', pageMargin: input.pageMargin ?? 0, textMeasurementCache }
      const fixedWidth = savedWidth ?? (input.paged && input.compactLayout !== undefined && !autoWidth ? preferredWidth : undefined)
      if (fixedWidth !== undefined) {
        try {
          const { measureNumberedWidth } = await import('@m3n/numbered-notation/width-measurement')
          const { prepared } = measureNumberedWidth(input.scoreDocument, fixedWidth, {
            settings: { ...settings, layoutTask: new NumberedLayoutTask() },
            candidatePolicy: { ...readingPolicy(input), geometryKey: {} },
            signal: input.signal,
          })
          const result = withReadingLayout(input, () => prepared.renderResult(true, input.coreGap))
          return { pages: result.pages.join(''), width: fixedWidth, message: numberedMessage(result.diagnostics) }
        } catch (error) {
          check()
          if (savedWidth === undefined) throw error
        }
      }
      const selection = autoWidth ? await selectNumberedScoreLayout(input.scoreDocument, { ...input, textMeasurementCache }, input.signal) : undefined
      const width = selection?.width ?? preferredWidth
      check()
      const prepared = selection?.prepared
      const result = withReadingLayout(input, () => prepared
        ? prepared.renderResult(input.paged, input.coreGap)
        : NumberedNotationScore.create(input.scoreDocument).renderResult({ ...settings, width, layoutTask: selection?.settings.layoutTask }))
      return { pages: result.pages.join(''), width, message: numberedMessage(result.diagnostics) }
    }
  }
  check()
  input.onPhase?.('layout')
  await yieldToPaint()
  check()
  const { pages, width, message = '' } = await render()
  check()

  const restoreReading = preserveScoreReading(target, input.scoreDocument)
  if (typeof pages === 'string') target.innerHTML = pages
  else target.replaceChildren(...pages)
  if (input.paged && input.sheetClass) wrapScorePagesIntoSheets(target, input.sheetClass)
  attachScoreReading(target, input.accessibleText ?? describeAccessibleScore(input.scoreDocument, { ...input, forDisplay: true }))
  restoreReading()
  if (input.autoWidth) target.dataset.selectedWidth = String(width)
  prefetchAlternateNotation(input.notationMode)
  return { message, width }
}

function numberedMessage(diagnostics: readonly { code: string; message: string }[]) {
  return [...new Set(diagnostics.filter(item => item.code.startsWith('NUMBERED_')).map(item => item.message))].join('；')
}
