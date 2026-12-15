import { analyzeM3N } from '@m3n/notation'
import { scoreReadingLayout, withScoreWidthCandidatePolicy, selectScoreSpacingTrial } from '@m3n/numbered-notation/layout'
import { scorePageCost } from '@m3n/numbered-notation/layout-quality'
import { createReadingObjectiveMeasurer } from './reading-objective-measurement.mjs'
import { readingPartitions, forceReadingPartition, hasExactMeasurePartition } from './lib/reading-partitions.mjs'
export { initialize } from './numbered-spacing-layout.mjs'

const fixtures = [
  { name: 'uniform', bars: Array(8).fill('1 2 3 4') },
  { name: 'mixed-rhythm', bars: ['1^ 2^', '(1 2 3 4 5 6 7 1e)', '1 2 3 4', '1^ 2^', '(1 2 3 4 5 6 7 1e)', '1 2 3 4', '1^ 2^', '1 2 3 4'] },
  { name: 'lyrics', bars: Array(8).fill('1 2 3 4'), lyrics: '春 天 花 开 '.repeat(8) },
]

export async function inspect(fixtureIndex, notation, compact, width) {
  const fixture = fixtures[fixtureIndex], reading = scoreReadingLayout(compact), tiers = reading.spacingTiers[notation]
  const source = '{4/4}\nN: ' + fixture.bars.join(' | ') + ' |||' + (fixture.lyrics ? '\nL: ' + fixture.lyrics : '')
  const analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid synthetic score')
  const score = analysis.score, count = score.parts.get('score').melody.filter(measure => measure.events.length).length
  if (count !== fixture.bars.length) throw new Error('Unexpected synthetic measure count')
  const baselineStarted = performance.now(), measure = await createReadingObjectiveMeasurer(score, notation, reading, { neighboringRows: false })
  const baselineTrials = []
  for (const tier of tiers) baselineTrials.push(await measure(width, tier))
  const rank = trial => ({ pages: trial.candidate.pageCount, cost: trial.candidate.totalCost, spacing: trial.candidate.spacingTier.noteGap })
  const choose = trials => withScoreWidthCandidatePolicy(reading, () => selectScoreSpacingTrial(trials, rank)).trial
  const baseline = choose(baselineTrials), baselineMs = performance.now() - baselineStarted
  const enumerationStarted = performance.now(), accepted = [], partitions = readingPartitions(count)
  let tested = 0, reconstructed = false
  for (const ends of partitions) {
    const forced = forceReadingPartition(score, ends), measureForced = await createReadingObjectiveMeasurer(forced, notation, reading, { neighboringRows: false })
    for (const tier of tiers) {
      const result = await measureForced(width, tier)
      tested++
      if (!hasExactMeasurePartition(result.measureRows, ends)) continue
      accepted.push({ ...result, ends })
      if (JSON.stringify(result.measureRows) === JSON.stringify(baseline.measureRows) && tier.noteGap === baseline.candidate.spacingTier.noteGap) {
        if (Math.abs(result.candidate.totalCost - baseline.candidate.totalCost) > 1e-10 || result.candidate.pageCount !== baseline.candidate.pageCount)
          throw new Error('Explicit breaks do not reproduce automatic geometry')
        reconstructed = true
      }
    }
  }
  if (!reconstructed) throw new Error('Production winner is outside the bar-boundary oracle scope')
  const best = choose(accepted)
  const describe = trial => ({ tier: trial.candidate.spacingTier, pages: trial.candidate.pageCount, rows: trial.candidate.rows,
    rowLengths: trial.measureRows.map(row => row.length), totalCost: trial.candidate.totalCost,
    combinedCost: trial.candidate.totalCost + scorePageCost(trial.candidate.pageCount, reading.pageCostWeight),
    spacing: trial.candidate.spacingCost, vertical: trial.candidate.verticalCost, bottomWhitespace: trial.candidate.bottomWhitespaceCost })
  const original = describe(baseline), exhaustive = describe(best)
  return { fixture: fixture.name, source, notation, compact, width, measures: count, partitions: partitions.length, testedTrials: tested, feasibleTrials: accepted.length,
    baselineMs, enumerationMs: performance.now() - enumerationStarted, baseline: original, exhaustive,
    costGain: original.combinedCost - exhaustive.combinedCost,
    scope: 'All original-measure boundary partitions under the reader spacing rule at this width. No intra-measure split enumeration or width search.' }
}

export const fixtureCount = fixtures.length
