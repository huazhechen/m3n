import type { ScoreSemantics } from './notation/score-semantics.js'
import type { ScoreInteraction } from './notation/score-interaction.js'
import { locateScoreDiagnostics } from './notation/diagnostic-locations.js'
import { validateSectionOrder } from './notation/section-order.js'
import { validateLyricEscapes } from './notation/lyrics.js'
import type { ScoreDiagnostic } from './notation/diagnostics.js'
import { parseM3NDocument } from './m3n-direct.js'
import { projectM3NDocument, type M3NDocumentProjection } from './notation/m3n-document.js'
import { measurePlaybackPasses } from './notation/repeats.js'
import type { ScoreDocument } from './notation/score-document.js'
import { validateScoreDocument } from './notation/score-rules.js'
import { validateM3NSyntaxTree } from './notation/syntax-rules.js'
import type { M3NSyntaxTree } from './notation/syntax-tree.js'
import { validateSourceRules } from './notation/source-validation.js'
import { preparePhraseValidation, validatePhrasePlaybackPasses, validatePhraseSpans, validatePhraseHarmony, validatePhraseLyrics } from './notation/phrase-validation.js'
export { phraseLyricTargets } from './notation/phrase-validation.js'

type ValidationContext = { semantics?: ScoreSemantics; interaction?: ScoreInteraction; document?: ScoreDocument; projection?: M3NDocumentProjection; syntaxTree?: M3NSyntaxTree }

function validationResult(source: string, options: { skipBeatValidation?: boolean }, context: ValidationContext = {}) {
  const projected = context.projection ?? projectM3NDocument(source, context.syntaxTree)
  const parsed = context.document ?? parseM3NDocument(source, projected)
  const typedSourceRuleDiagnostics = validateSourceRules(projected.syntaxTree, projected.structure)
  const playbackPasses = projected.structure.sections.length ? measurePlaybackPasses(parsed.parts.get('score')?.melody ?? [], context.semantics) : undefined
  const phrasePreparation = projected.structure.sections.length ? preparePhraseValidation(parsed, context.semantics) : undefined
  const phraseDiagnostics = projected.structure.sections.length > 0
    ? validatePhrasePlaybackPasses(parsed, projected.structure, playbackPasses, phrasePreparation)
    : []
  const phraseSpanDiagnostics = projected.structure.sections.length > 0
    ? validatePhraseSpans(parsed, projected.structure, phrasePreparation)
    : []
  const harmonyDiagnostics = projected.structure.sections.length > 0
    ? validatePhraseHarmony(parsed, projected.structure, phrasePreparation)
    : []
  const lyricDiagnostics = projected.structure.sections.length > 0 ? validatePhraseLyrics(parsed, projected.structure, playbackPasses, phrasePreparation) : []
  const scoreDiagnostics = validateScoreDocument(parsed, { ...options, source })
  const syntaxDiagnostics = validateM3NSyntaxTree(projected.syntaxTree)
  const escapeDiagnostics = projected.structure.sections.flatMap(section => section.phrases.flatMap(phrase => phrase.lyrics.flatMap(lyric => validateLyricEscapes(lyric.text, lyric.start))))
  // A malformed atom or quoted value can remove notes from the projection.
  // Do not turn that same row into secondary meter/alignment errors.
  const brokenRows = projected.syntaxTree.lines.filter(line => line.row && typedSourceRuleDiagnostics.some(diagnostic => diagnostic.severity === 'error'
    && diagnostic.code === 'M3N_SOURCE_SYNTAX'
    && diagnostic.range && diagnostic.range.start >= line.start && diagnostic.range.start <= line.end))
  const causedByBrokenRow = (diagnostic: ScoreDiagnostic) => diagnostic.range && brokenRows.some(row => diagnostic.range!.start <= row.end && diagnostic.range!.end >= row.start)
  const sourceDiagnostics = [
    ...typedSourceRuleDiagnostics,
    ...phraseDiagnostics,
    ...phraseSpanDiagnostics,
    ...harmonyDiagnostics,
    ...lyricDiagnostics,
  ]
  return locateScoreDiagnostics([...projected.structure.diagnostics, ...sourceDiagnostics, ...escapeDiagnostics, ...syntaxDiagnostics, ...scoreDiagnostics.filter(diagnostic => !diagnostic.code.startsWith('M3N_METER_') || !causedByBrokenRow(diagnostic)), ...validateSectionOrder(parsed, projected)], source, parsed, projected, context.interaction)
}

export function validateM3NDiagnostics(source: string, options: { skipBeatValidation?: boolean } = {}, document?: ScoreDocument, context: Omit<ValidationContext, 'document'> = {}): ScoreDiagnostic[] {
  return validationResult(source, options, { ...context, document })
}
