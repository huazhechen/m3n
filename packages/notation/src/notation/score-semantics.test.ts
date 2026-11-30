import { expect, it } from 'vitest'
import { analyzeM3N } from './analysis.js'
import { prepareScoreSemantics } from './score-semantics.js'
import { deriveScoreInteraction } from './score-interaction.js'
import { scoreEventIds } from '../score-event-ids.js'
import { unfoldScorePerformance } from './performance-order.js'
import { compileScorePerformance } from '../performance.js'
import { resolveScorePitches, resolveScoreTrillPitches } from './score-rules.js'

it('shares semantics across analysis, repeated consumers and the worker boundary', () => {
  const analysis = structuredClone(analyzeM3N('{2/4}\nN: 1#~ 1 | 2{tr} 3 :|||\nL1: 春 风 来\nL2: 秋 雨 落'))
  const { score, semantics, interaction } = analysis
  expect(semantics.document).toBe(score)
  expect(deriveScoreInteraction(score, semantics)).toBe(interaction)
  expect(scoreEventIds(score, semantics)).toBe(semantics.eventIds)
  const staff = score.parts.get('score')!.melody
  expect(resolveScorePitches(staff, semantics)).toEqual(resolveScorePitches(staff))
  expect(resolveScoreTrillPitches(staff, semantics)).toBe(semantics.pitches.get(staff)!.upperNeighbors)
  const expanded = unfoldScorePerformance(score, semantics)
  expect(unfoldScorePerformance(score, semantics)).toBe(expanded)
  expect(expanded).toEqual(unfoldScorePerformance(score))
  const performance = compileScorePerformance(score, semantics)
  expect(compileScorePerformance(score, semantics)).toBe(performance)
  expect(performance).toEqual(compileScorePerformance(score))
  const transferred = structuredClone({ score, semantics })
  expect(transferred.semantics.document).toBe(transferred.score)
  expect(compileScorePerformance(transferred.score, transferred.semantics)).toBe(transferred.semantics.performance)
  expect(scoreEventIds(transferred.semantics.unfolded!.document, transferred.semantics.unfolded)).toBe(transferred.semantics.unfolded!.eventIds)
})

it('keeps preparations explicit and independent after programmatic edits', () => {
  const { score, semantics } = analyzeM3N('{1/4}\nN: 1 |||')
  const before = compileScorePerformance(score, semantics)
  score.parts.get('score')!.melody[0]!.events[0]!.pitches = ['2']
  const after = compileScorePerformance(score, prepareScoreSemantics(score))
  expect(before.notes[0]!.pitch).not.toBe(after.notes[0]!.pitch)
  const other = analyzeM3N('{1/4}\nN: 3 |||').score
  expect(() => deriveScoreInteraction(other, semantics)).toThrow('不能跨文档复用')
})
