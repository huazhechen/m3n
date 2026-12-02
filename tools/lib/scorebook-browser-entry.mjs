import { join } from 'node:path'

/** All browser audits use one freshly built harness, with fresh page contexts. */
export function scorebookBrowserEntry(root) {
  const exports = [
    ['*', 'tools/scorebook-layout.mjs'],
    ['buildOnlineScorebook', 'src/lib/online-scorebook.ts'],
    ['renderScoreInto', 'src/lib/render-score.ts'],
    ['parseM3NDocument, scoreEventIds', 'packages/notation/dist/index.js'],
    ['NumberedNotationScore, prepareNumberedNotationFonts', 'packages/numbered-notation/dist/index.js'],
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
