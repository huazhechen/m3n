import { join } from 'node:path'

/** All browser audits use one freshly built harness, with fresh page contexts. */
export function scorebookBrowserEntry(root) {
  const exports = [
    ['*', 'tools/scorebook-layout.mjs'],
    ['default as parityPlan', 'config/scorebook/editorial-plan.json'],
    ['buildOnlineScorebook', 'src/lib/online-scorebook.ts'],
    ['probeWidthCandidates, chooseBestWidth, widthCandidates, optimizeScorebook, refineSharedWidths', 'packages/numbered-notation/dist/layout/index.js'],
    ['chooseNumberedScoreWidth, chooseStaffScoreWidth, renderScoreInto', 'src/lib/render-score.ts'],
    ['parseM3NDocument, scoreEventIds', 'packages/notation/dist/index.js'],
    ['measureNumberedWidth', 'packages/numbered-notation/dist/width-measurement.mjs'],
    ['NumberedLayoutTask, NumberedTextMeasurementCache, NumberedNotationScore, prepareNumberedNotationFonts', 'packages/numbered-notation/dist/index.js'],
    ['search as benchmarkNumberedSearch', 'tools/numbered-spacing-layout.mjs'],
    ['search as staffSearch', 'tools/staff-width-layout.mjs'],
    ['inspectScorePages', 'packages/numbered-notation/dist/audit/index.mjs'],
    ['compactPage', 'tools/scorebook-compact-layout.mjs'],
    ['describeAccessibleScore', 'src/lib/score-accessibility.ts'],
    ['attachScoreReading', 'src/lib/score-reading-dom.ts'],
    ['frameScoreImage', 'packages/score-renderer/src/score-image-frame.ts'],
    ['renderScoreCanvas', 'packages/score-renderer/src/score-export.ts'],
    ['scorebookFrontPages', 'src/lib/scorebook-front.ts'],
    ['vectorScorePdf', 'packages/score-renderer/src/score-pdf.ts'],
  ]
  return exports.map(([names, file]) => `export ${names === '*' ? '*' : `{${names}}`} from ${JSON.stringify(join(root, file))};`).join('\n')
}
