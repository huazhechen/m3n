import { exactScoreWidthPolicy, selectBestWidth, type MeasureWidth, type scoreReadingLayout } from '@m3n/numbered-notation/layout'
import { scoreLayoutYield } from './score-layout-yield'

/** The renderer and the catalog generator run the same exact width search. */
export async function selectScoreLayout<Prepared>(adapter: {
  measure(width: number, policy: Parameters<MeasureWidth>[1], onPrepared: (prepared: Prepared) => void): ReturnType<MeasureWidth>
}, signal?: AbortSignal, reading?: ReturnType<typeof scoreReadingLayout>, schedule?: () => Promise<unknown>) {
  let current: Prepared | undefined
  let winner: Prepared | undefined
  const onPrepared = (prepared: Prepared) => { current = prepared }
  const yieldForCandidate = schedule ? scoreLayoutYield(schedule, signal) : () => signal?.throwIfAborted()
  const { best } = await selectBestWidth(async (width, policy) => {
    await yieldForCandidate()
    return adapter.measure(width, { ...policy, geometryKey: {} }, onPrepared)
  }, {
    pageCostWeight: reading?.pageCostWeight, fontCostRange: reading?.fontCostRange,
    widthRange: reading?.widthRange,
    signal, onBest: () => { winner = current }, prune: true, candidatePolicy: exactScoreWidthPolicy,
  })
  return { width: best.width, prepared: winner, measurement: best }
}
