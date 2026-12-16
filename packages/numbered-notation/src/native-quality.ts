import { scoreLineQuality, scoreNumberedCost, scoreFullWidthSpacing, scoreVoltaSplits, scoreSpacingRows } from './layout/quality.js'
import type { NativeLayout } from './native-layout-model.js'
import { scoreHorizontalComfort } from './layout/policy.js'

export function nativeLayoutQuality(layout: Pick<NativeLayout, 'options' | 'margin' | 'systems' | 'pages' | 'verticalCost' | 'pageTurnCost' | 'bottomWhitespaceCost'>) {
  const width = layout.options.width
  const available = Math.max(1, width - layout.margin * 2)
  const densities = layout.systems.map(system => system.horizontalDensity ?? system.measures.reduce((sum, measure) => sum + measure.minimum, 0) / available)
  const lastSystem = layout.systems.at(-1)
  const lastMeasure = lastSystem?.measures.at(-1)
  const rightEdge = width - layout.margin
  const lastLineSlack = lastSystem?.targetWidth !== undefined ? Math.max(0, 1 - lastSystem.targetWidth / lastSystem.availableWidth!)
    : lastMeasure ? Math.max(0, Math.min(1, (rightEdge - lastMeasure.end) / available)) : 0
  const costs = scoreNumberedCost(width, densities)
  const comfort = scoreHorizontalComfort()
  // Width/tier candidates all pay for a full-width ending. Rendering cannot
  // improve their horizontal rank by shortening a difficult tail.
  const spacing = scoreFullWidthSpacing(layout.systems, comfort, index =>
    Math.max(1, layout.systems[index]!.availableWidth ?? available) * (1 - densities[index]!))
  const voltaSplitCost = scoreVoltaSplits(layout.systems, measure => measure)
  const rendered = scoreSpacingRows(layout.systems.map(system => ({ ending: system.sectionEnding, gap: system.unitRhythmicGap,
    gaps: system.rhythmicGaps ?? [], visualDensityCost: system.visualDensityCost, width: system.targetWidth ?? available, available: system.availableWidth ?? available })),
    comfort)
  const verticalCost = layout.verticalCost ?? 0
  const pageTurnCost = layout.options.paged ? layout.pageTurnCost ?? 0 : 0
  const bottomWhitespaceCost = layout.options.paged ? layout.bottomWhitespaceCost ?? 0 : 0
  return { ...costs, ...spacing, voltaSplitCost, endingWhitespaceCost: rendered.endingWhitespaceCost, renderedSpacingCost: rendered.spacingCost, verticalCost, bottomWhitespaceCost, pageTurnCost, totalCost: (spacing.spacingCost + voltaSplitCost) + costs.overflowCost + costs.fontSizeCost + verticalCost + bottomWhitespaceCost + pageTurnCost, pageCount: layout.pages.length, ...scoreLineQuality(densities, lastLineSlack) }
}
