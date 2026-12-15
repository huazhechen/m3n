import type { ScoreDocument } from '@m3n/notation'
import type { StaffMeasurementTask, StaffSettings } from '@m3n/score-renderer/staff'

let staffResourcesReady = false
let staffResourcesRequest: Promise<typeof import('@m3n/score-renderer/staff')> | undefined
export function loadStaffResources(onPhase?: (phase: 'loading-staff') => void) {
  if (!staffResourcesReady) onPhase?.('loading-staff')
  staffResourcesRequest ??= (async () => {
    const renderer = await import('@m3n/score-renderer/staff')
    staffResourcesReady = true
    return renderer
  })().catch(error => { staffResourcesRequest = undefined; throw error })
  return staffResourcesRequest
}

type StaffRenderer = Awaited<ReturnType<typeof loadStaffResources>>['prepareStaffScore']

/** Reader and practice use the same screen fonts and staff projection.
 * A continued stream owns its projection so hiding the opening meter
 * cannot affect a reader or another batch. */
export async function prepareStaffView(score: ScoreDocument, settings: StaffSettings, options: {
  signal?: AbortSignal
  task?: StaffMeasurementTask
  prepared?: Awaited<ReturnType<StaffRenderer>>
  continuation?: boolean
} = {}) {
  if (options.prepared) return options.prepared
  const { prepareStaffScore, prepareStaffMeasurementTask } = await loadStaffResources()
  const input = { systemCjk: true, ...settings }
  let task = options.task
  if (options.continuation) {
    task = await prepareStaffMeasurementTask(score, input, options.signal)
    task.document.measures[0]!.showMeter = false
  }
  return prepareStaffScore(score, input, options.signal, task)
}
