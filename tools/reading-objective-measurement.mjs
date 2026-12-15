import { PreparedNumberedNotationScore, NumberedLayoutTask, NumberedTextMeasurementCache } from '@m3n/numbered-notation'
import { prepareStaffMeasurementTask } from '@m3n/score-renderer/staff'
import { measureStaffWidth } from '@m3n/score-renderer/staff-measurement'
import { withScoreWidthCandidatePolicy } from '@m3n/numbered-notation/layout'

/** Both objective audits use the production adapters and the same exact,
 * independently completed tier geometry. Tasks remain scoped to one score. */
export async function createReadingObjectiveMeasurer(score, notation, reading, { neighboringRows = true } = {}) {
  const settings = { systemCjk: false, neighboringRows, spacingTiers: reading.spacingTiers[notation] }
  const task = notation === 'staff' ? await prepareStaffMeasurementTask(score, settings) : undefined
  const numbered = { layoutTask: new NumberedLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache() }
  return async (width, tier) => {
    const options = { ...settings, spacingTiers: [tier] }
    if (notation === 'staff') {
      let prepared
      const candidate = await measureStaffWidth(score, width, options, undefined, { task, candidatePolicy: reading, onPrepared: value => { prepared = value } })
      const info = withScoreWidthCandidatePolicy(reading, () => prepared.layoutInfo())
      return { candidate, lines: info.lines, measureRows: info.lines.map(line => line.measures) }
    }
    return withScoreWidthCandidatePolicy(reading, () => {
      const prepared = new PreparedNumberedNotationScore(score, { ...numbered, ...options, width, pageMargin: 0 })
      const info = prepared.layoutInfo()
      return { candidate: { ...prepared.quality, width, pageCount: prepared.pageCount, rows: prepared.systemCount, spacingTier: tier, outside: [], overlaps: [] },
        lines: info.lines, measureRows: info.measureRows }
    })
  }
}
