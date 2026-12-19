import { exactScoreWidthPolicy, selectBestWidth, type MeasureWidth, type PrepareWidthCandidate, type scoreReadingLayout } from '@m3n/numbered-notation/layout'
import { scoreLayoutYield } from './score-layout-yield'

/** The renderer and the catalog generator run the same exact width search. */
export async function selectScoreLayout<Prepared>(adapter: {
  measure(width: number, policy: Parameters<MeasureWidth>[1], onPrepared: (prepared: Prepared) => void): ReturnType<MeasureWidth>
  prepare(width: number, policy: Parameters<PrepareWidthCandidate>[1], onPrepared: (prepared: Prepared) => void): ReturnType<PrepareWidthCandidate>
}, signal?: AbortSignal, reading?: ReturnType<typeof scoreReadingLayout>, schedule?: () => Promise<unknown>) {
  let current: Prepared | undefined
  let winner: Prepared | undefined
  const onPrepared = (prepared: Prepared) => { current = prepared }
  const yieldForCandidate = schedule ? scoreLayoutYield(schedule, signal) : () => signal?.throwIfAborted()
  const { best } = await selectBestWidth(async (width, policy) => {
    await yieldForCandidate()
    return adapter.measure(width, policy, onPrepared)
  }, {
    pageCostWeight: reading?.pageCostWeight, fontCostRange: reading?.fontCostRange,
    widthRange: reading?.widthRange, iterative: reading !== undefined,
    signal, onBest: () => { winner = current }, prune: true, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: async (width, policy) => {
      await yieldForCandidate()
      const plan = await adapter.prepare(width, policy, onPrepared)
      return { ...plan, complete: async completionPolicy => {
        await yieldForCandidate()
        return plan.complete(completionPolicy)
      } }
    },
  })
  return { width: best.width, prepared: winner, measurement: best }
}
