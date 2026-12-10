import { scoreLineQuality, scoreNumberedCost, scoreNumberedSpacing, scoreSpacingRows } from './layout/quality.js'
import type { NativeLayout } from './native-layout-model.js'
import { scoreLayoutConfig } from './score-layout-config.js'

export function nativeLayoutQuality(layout: Pick<NativeLayout, 'options' | 'margin' | 'systems' | 'pages' | 'verticalCost' | 'bottomWhitespaceCost'>) {
  const width = layout.options.width
  const available = Math.max(1, width - layout.margin * 2)
  const densities = layout.systems.map(system => system.horizontalDensity ?? system.measures.reduce((sum, measure) => sum + measure.minimum, 0) / available)
  const lastSystem = layout.systems.at(-1)
  const lastMeasure = lastSystem?.measures.at(-1)
  const rightEdge = width - layout.margin
  const lastLineSlack = lastSystem?.targetWidth !== undefined ? Math.max(0, 1 - lastSystem.targetWidth / lastSystem.availableWidth!)
    : lastMeasure ? Math.max(0, Math.min(1, (rightEdge - lastMeasure.end) / available)) : 0
  const costs = scoreNumberedCost(width, densities)
  const tight = scoreLayoutConfig.numbered.noteGapCandidates[0]!, loose = scoreLayoutConfig.numbered.noteGapCandidates.at(-1)!
  // Width/tier candidates all pay for a full-width ending. Rendering cannot
  // improve their horizontal rank by shortening a difficult tail.
  const spacing = scoreNumberedSpacing(layout.systems.flatMap(system => system.fullWidthRhythmicGaps ?? system.rhythmicGaps ?? []), loose, tight,
    layout.systems.flatMap(system => (system.fullWidthRhythmicGap ?? system.unitRhythmicGap) === undefined ? [] : [system.fullWidthRhythmicGap ?? system.unitRhythmicGap!]))
  const rendered = scoreSpacingRows(layout.systems.map(system => ({ ending: system.sectionEnding, gap: system.unitRhythmicGap,
    gaps: system.rhythmicGaps ?? [], width: system.targetWidth ?? available, available: system.availableWidth ?? available })),
    { reference: loose, tight })
  const verticalCost = layout.verticalCost ?? 0
  const bottomWhitespaceCost = layout.options.paged ? layout.bottomWhitespaceCost ?? 0 : 0
  return { ...costs, ...spacing, endingWhitespaceCost: rendered.endingWhitespaceCost, renderedSpacingCost: rendered.spacingCost, verticalCost, bottomWhitespaceCost, totalCost: spacing.spacingCost + costs.overflowCost + costs.fontSizeCost + verticalCost + bottomWhitespaceCost, pageCount: layout.pages.length, ...scoreLineQuality(densities, lastLineSlack) }
}
