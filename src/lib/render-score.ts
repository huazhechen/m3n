import type { ScoreSemantics, ScoreDocument } from '@m3n/notation'
import { scoreDisplayDocument } from './score-display-document'
import { displaySpacing, layoutScore, prepareLayoutInput, selectScoreLayout, type NotationMode, type PreparedScoreLayout } from '@m3n/score-core/rendering'
import { wrapScorePagesIntoSheets } from '@m3n/score-renderer/view'
import { describeAccessibleScore } from './score-accessibility'
import { attachScoreReading, preserveScoreReading } from './score-reading-dom'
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
  const selection = await selectScoreLayout<import('@m3n/numbered-notation').PreparedNumberedNotationScore>({
    measure: (width, candidatePolicy, onPrepared) => measureNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }).candidate,
    prepare: (width, candidatePolicy, onPrepared) => prepareNumberedWidth(scoreDocument, width, { settings: taskSettings, signal, candidatePolicy, onPrepared }),
  }, yieldToBrowser, signal)
  return { ...selection, settings: taskSettings }
}

export async function chooseNumberedScoreWidth(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  return (await selectNumberedScoreLayout(scoreDocument, settings, signal)).width
}

async function selectStaffScoreLayout(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  const { prepareStaffMeasurementTask } = await loadStaffResources()
  const task = await prepareStaffMeasurementTask(scoreDocument, settings, signal)
  const { measureStaffWidth, prepareStaffWidth } = await import('@m3n/score-renderer/staff-measurement')
  const selection = await selectScoreLayout<Awaited<ReturnType<typeof import('@m3n/score-renderer/staff')['prepareStaffScore']>>>({
    measure: (width, candidatePolicy, onPrepared) => measureStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
    prepare: (width, candidatePolicy, onPrepared) => prepareStaffWidth(scoreDocument, width, settings, signal, { task, candidatePolicy, onPrepared }),
  }, yieldToBrowser, signal)
  return { width: selection.width, task, render: selection.prepared }
}

export async function chooseStaffScoreWidth(scoreDocument: ScoreDocument, settings: WidthSearchSettings, signal?: AbortSignal) {
  return (await selectStaffScoreLayout(scoreDocument, settings, signal)).width
}

/** Screen and PNG downloads share the selected notation and settings. */
export type ScoreDisplaySettings = Pick<ScoreRenderInput, 'fontScope' | 'width' | 'paged' | 'notationMode' | 'measureNumbers' | 'transpose' | 'tempoScale' | 'coreGap'> & { width: number; showLyrics?: boolean }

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

type ReaderPages = SVGSVGElement[] | string

export async function renderScoreInto(target: HTMLElement, options: ScoreRenderInput) {
  const input = prepareLayoutInput(options)
  const check = () => input.signal?.throwIfAborted()
  check()
  if (input.autoWidth) delete target.dataset.selectedWidth
  // Also cover editors and embedded scores that do not use reader-route preparation.
  if (input.notationMode !== 'staff') void prepareStaffResources().catch(() => {})
  input.onPhase?.('loading-library')
  const fonts = async () => {
    const { prepareNumberedNotationFonts } = await import('@m3n/numbered-notation/fonts')
    check()
    await prepareNumberedNotationFonts(input.scoreDocument, {
      ...input, onLoading: () => { check(); input.onPhase?.('loading-fonts') },
    })
  }
  const { pages, width, message = '' } = await layoutScore<ScoreRenderInput, ReaderPages>(input, {
    staff: {
      async prepare() {
        const [{ prepareStaffScore }] = await Promise.all([loadStaffResources(input.onPhase), fonts()])
        return async (preferredWidth, autoWidth): Promise<PreparedScoreLayout<ReaderPages>> => {
          const selection = autoWidth ? await selectStaffScoreLayout(input.scoreDocument, input, input.signal) : undefined
          const width = selection?.width ?? preferredWidth
          check()
          const render = selection?.render ?? await prepareStaffScore(input.scoreDocument, { ...input, width }, input.signal, selection?.task)
          return { pages: render(input.paged), width }
        }
      },
    },
    movable: {
      async prepare() {
        const [{ NumberedNotationScore, NumberedTextMeasurementCache }] = await Promise.all([
          import('@m3n/numbered-notation'), fonts(),
        ])
        return async (preferredWidth, autoWidth): Promise<PreparedScoreLayout<ReaderPages>> => {
          const textMeasurementCache = input.textMeasurementCache ?? new NumberedTextMeasurementCache()
          const selection = autoWidth ? await selectNumberedScoreLayout(input.scoreDocument, { ...input, textMeasurementCache }, input.signal) : undefined
          const width = selection?.width ?? preferredWidth
          check()
          const score = NumberedNotationScore.create(input.scoreDocument)
          const prepared = selection?.prepared
          const pages = prepared
            ? input.paged ? prepared.renderPaged(input.coreGap) : prepared.renderContinuous(input.coreGap)
            : score.render({ ...input, width, pageMargin: input.pageMargin ?? 0, textMeasurementCache, layoutTask: selection?.settings.layoutTask })
          const message = [...new Set(score.diagnostics.filter(item => item.code.startsWith('NUMBERED_')).map(item => item.message))].join('；')
          return { pages: pages.join(''), width, message }
        }
      },
    },
  }, () => {
    input.onPhase?.('layout')
    return yieldToPaint()
  })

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
