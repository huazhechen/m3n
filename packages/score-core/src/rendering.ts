import { DEFAULT_PREFERRED_WIDTH, assertScoreSemantics, prepareScoreSemantics, type ScoreDocument, type ScoreSemantics } from '@m3n/notation'
import { exactScoreWidthPolicy, scoreDisplaySpacing, selectBestWidth, type MeasureWidth, type PrepareWidthCandidate, type WidthMeasurement } from '@m3n/numbered-notation/layout'

export type RenderCancellation = { throwIfAborted(): void }
export type NotationMode = 'movable' | 'staff'
export type ScoreLayoutRequest = {
  notationMode?: NotationMode
  scoreDocument: ScoreDocument
  semantics?: ScoreSemantics
  paged: boolean
  coreGap?: number
  width?: number
  autoWidth?: boolean
  signal?: RenderCancellation
}
export type PreparedScoreLayout<T> = { pages: T; width: number; message?: string }
type LayoutInput<I> = I & { semantics: ScoreSemantics; coreGap?: number }
type LayoutAdapter<I extends ScoreLayoutRequest, T> = {
  prepare(input: LayoutInput<I>): Promise<(width: number, autoWidth: boolean) => Promise<PreparedScoreLayout<T>>>
}
type LayoutPlatforms<I extends ScoreLayoutRequest, T> = Record<NotationMode, LayoutAdapter<I, T>>

export function displaySpacing(settings: Pick<ScoreLayoutRequest, 'notationMode' | 'paged' | 'coreGap'>) {
  const defaults = scoreDisplaySpacing(settings.notationMode === 'staff' ? 'staff' : 'numbered', settings.paged)
  return { coreGap: settings.coreGap ?? defaults.coreGap }
}

export function prepareLayoutInput<I extends ScoreLayoutRequest>(input: I): LayoutInput<I> {
  const semantics = input.semantics ?? prepareScoreSemantics(input.scoreDocument)
  assertScoreSemantics(input.scoreDocument, semantics)
  return { ...input, ...displaySpacing(input), semantics }
}

/** Both formats prepare resources, yield for layout, then render without touching the view. */
export async function layoutScore<I extends ScoreLayoutRequest, T>(input: LayoutInput<I>, adapters: LayoutPlatforms<I, T>, yieldBeforeLayout: () => Promise<void>) {
  const check = () => input.signal?.throwIfAborted()
  check()
  const render = await adapters[input.notationMode ?? 'movable'].prepare(input)
  check()
  await yieldBeforeLayout()
  check()
  const result = await render(input.width ?? DEFAULT_PREFERRED_WIDTH, input.autoWidth ?? false)
  check()
  return result
}

/** Keep scheduling and cancellation identical for both notation adapters. */
export async function searchScoreWidth(measure: MeasureWidth, prepare: PrepareWidthCandidate, yieldToPlatform: () => Promise<void>, signal?: RenderCancellation, onBest?: (measurement: WidthMeasurement) => void) {
  const yieldForCandidate = async () => {
    await yieldToPlatform()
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


/** Retain the exact winning plan while the platform supplies notation geometry. */
export async function selectScoreLayout<Prepared>(adapter: {
  measure(width: number, policy: Parameters<MeasureWidth>[1], onPrepared: (prepared: Prepared) => void): ReturnType<MeasureWidth>
  prepare(width: number, policy: Parameters<PrepareWidthCandidate>[1], onPrepared: (prepared: Prepared) => void): ReturnType<PrepareWidthCandidate>
}, yieldToPlatform: () => Promise<void>, signal?: RenderCancellation) {
  let current: Prepared | undefined
  let winner: Prepared | undefined
  const onPrepared = (prepared: Prepared) => { current = prepared }
  const width = await searchScoreWidth(
    (width, policy) => adapter.measure(width, policy, onPrepared),
    (width, policy) => adapter.prepare(width, policy, onPrepared),
    yieldToPlatform, signal, () => { winner = current },
  )
  return { width, prepared: winner }
}
