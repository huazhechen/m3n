import { registerScoreFontDesigns } from '@m3n/numbered-notation/fonts'
import { prepareStaffMeasurementTask } from '@m3n/score-renderer/staff'
import { measureStaffWidth } from './staff-width-measurement.mjs'
import { WidthSearchPruned } from '../scorebook-width.mjs'

let score, settings, task
self.onmessage = async ({ data: { id, method, args } }) => {
  try {
    let value
    if (method === 'fonts') await registerScoreFontDesigns(args[0])
    else if (method === 'prepare') {
      ;[score, settings] = args
      task = await prepareStaffMeasurementTask(score, settings)
    } else if (method === 'release') score = settings = task = undefined
    else if (method === 'measure') value = await measureStaffWidth(score, args[0], settings, undefined, { task, candidatePolicy: args[1] })
    else throw new Error('Unknown width worker request')
    self.postMessage({ id, value })
  } catch (error) {
    self.postMessage({ id, error: String(error.message ?? error), pruned: error instanceof WidthSearchPruned })
  }
}
