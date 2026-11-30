import { analyzeM3N } from '@m3n/notation'
import { registerScoreFontBundle } from '@m3n/numbered-notation/fonts'
import { chooseNumberedScoreWidth, chooseStaffScoreWidth } from '../src/lib/render-score'
import { serializeScoreWidth } from '../src/lib/score-width-key'
import type { ScoreFontScope } from '@m3n/numbered-notation'

export async function initialize(fonts: Parameters<typeof registerScoreFontBundle>[0]) {
  registerScoreFontBundle(fonts)
}

/** Use production searches, settings and exact policies, with no persistent cache. */
export async function generate(source: string, fontScope: ScoreFontScope) {
  const analysis = analyzeM3N(source)
  if (analysis.diagnostics.some(item => item.severity === 'error')) throw new Error('Invalid score source')
  const results: Record<string, { key: string; width: number }> = {}
  for (const mode of ['movable', 'fixed', 'staff'] as const) {
    const settings = { paged: true, fontScope, notationMode: mode, fixedDo: mode === 'fixed' }
    const notation = mode === 'staff' ? 'staff' : 'numbered'
    const width = await (notation === 'staff' ? chooseStaffScoreWidth : chooseNumberedScoreWidth)(analysis.score, settings)
    results[mode] = { key: serializeScoreWidth(analysis.score, settings, notation), width }
  }
  return results
}
