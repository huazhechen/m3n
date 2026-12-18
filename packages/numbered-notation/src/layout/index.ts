/** Notation-independent layout contracts and exact solvers.
 * Adapters supply musical widths, safe bounds and exact measured row geometry.
 */
export { planScoreLinesGlobally, type ScoreLineCandidate } from './line-breaking.js'
export { greedyScoreLines, planScoreLinesWithinPages } from './page-line-breaking.js'
export { prepareScoreCorePageLowerBound, scoreTwoPageTurnCanWin, scoreCorePageLowerBound, scoreUnpositionedCoreBound, scoreCorePageCostCanWin, scoreCorePagePlanCanWin, scorePageFloorCanWin } from './height-feasibility.js'
export { prepareScorePagination, fitSharedScorePage, type ScorePageBlock } from './pagination.js'
export { scoreHeightEnvelope, mergeScoreHeightEnvelopes, scoreEnvelopeBlock, type ScoreHeightEnvelope } from './height-envelope.js'
export { planScoreLinesWithRefinedPages, measureScoreGreedyPageCeiling, type ScorePageCostModel } from './refined-page-breaking.js'
export { scorePageCollision, scorePageDistance } from './page-collision.js'
export { sortedScoreInkSeparation as sortedInkSeparation } from './ink-separation.js'
export type { ScoreInk } from './geometry.js'
export { minimumScorePlanBound, scorePlanPageCeiling, selectScoreLayoutTrial, scorePlanProofCost, orderScoreLayoutTrials, compareScoreLayoutTrials, scoreLayoutTrialPageCeiling, scoreWidthCandidateCanWin, scoreWidthCandidatePageCeiling, type ScoreLayoutTrial } from './layout-trials.js'

export { scoreLayoutConfig } from '../score-layout-config.js'
export * from './policy.js'
export { measureComfortWidth } from './comfort-width.js'
export { fitNaturalScoreRow, chooseScoreEndingWidth, fitScoreEndingWidth, selectScoreEndingWidth, scoreEndingProbeWidth, inheritedScoreEndingWidth } from './last-line-width.js'
export { scoreNumberedFontCost, scoreBottomWhitespace, scoreSpacingRows, scoreFullWidthSpacing, scoreVoltaSplits, prepareScoreVoltaCost, type ScoreSpacingRow, type ScoreSpacingComfort, scoreLineQuality, scoreNumberedSpacing as scorePhysicalSpacing, scoreNumberedCost as scoreLayoutCosts } from './quality.js'
export { applyScorePairGap, cacheScoreMinimumSpacing, scoreSpacingStretch, solveScoreSpacing, fitSpacingSprings, type SpacingColumn } from './spacing.js'
export { scoreVisualDensity, scoreReadingWindows, type ReadingPoint } from './reading-density.js'
export { inheritElasticWidth, elasticLineBadness, solveElasticSprings, type SpacingSpring, type ElasticSpacing } from './elastic-spacing.js'
export { balanceScorePageTail } from './page-tail.js'

export { createWidthGeometryCache, exactScoreWidthPolicy, withScoreWidthCandidatePolicy, scoreWidthPolicyState, type ScoreWidthCandidatePolicy, type ScoreWidthCandidateBound } from './width-candidate-policy.js'

export { singlePageNeighbors, singlePageProof, visitScoreNeighbors } from './single-page-neighbors.js'
export { planScoreRows, planScoreRowCandidates, prepareScoreRowSearch } from './row-planning.js'
export { ScoreBreakPlanCache, ScoreRowGeometryCache, scoreNumbersEqual } from './row-geometry-cache.js'

export { measureScoreRhythmicIntervals, type ScoreRhythmicInterval } from './rhythmic-spacing.js'

export { prepareScoreStretch, scoreStretchForce, scoreStretchAtForce, mergeScoreStretch, distributeScoreStretchGroups, inheritScoreStretchWidth, type ScoreStretch } from './stretch-spacing.js'

export { scoreInkChannel } from './ink-separation.js'

export * from './width-search.mjs'
export * from './scorebook-packing.mjs'

export { describeScoreWidthSearch } from './width-diagnostics.js'
export * from './lyric-coverage.js'
export { solveScoreTrials, minimumScoreTrialBound } from './trial-search.js'
