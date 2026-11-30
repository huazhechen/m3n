import { formatScoreDiagnostic, type ScoreDiagnostic } from './diagnostics.js'
import type { ScoreDocument, ScoreMeasure } from './score-document.js'
import type { M3NDocumentProjection } from './m3n-document.js'
import { lyricBarOffsets } from './lyrics.js'
import { deriveScoreInteraction, type ScoreInteraction } from './score-interaction.js'

/** Written measure numbers agree with engraving: rests advance N bars; interludes are unnumbered. */
export function locateScoreDiagnostics(diagnostics: ScoreDiagnostic[], source: string, document: ScoreDocument, projection: M3NDocumentProjection, interaction?: ScoreInteraction): ScoreDiagnostic[] {
  if (!diagnostics.length) return diagnostics
  const melody = document.parts.get('score')?.melody ?? []
  const numbers = new Map<ScoreMeasure, number>()
  let number = 0
  for (const measure of melody) {
    if (!measure.events.length && !measure.multiRest && !measure.interlude && measure.barEnd === undefined) continue
    if (!measure.interlude) numbers.set(measure, number + 1)
    number += measure.interlude ? 0 : measure.multiRest ?? 1
  }
  const rows = projection.syntaxTree.lines.flatMap(line => line.row ? [line.row] : [])
  const rowMeasures = new Map<number, ScoreMeasure[]>()
  const forRow = (start: number, end: number) => {
    const cached = rowMeasures.get(start)
    if (cached) return cached
    const result = melody.filter(measure => measure.events.some(event => event.sourceStart >= start && event.sourceStart < end)
    || measure.barEnd !== undefined && measure.barEnd > start && measure.barEnd <= end)
    rowMeasures.set(start, result)
    return result
  }
  const phrasesByStart = new Map(projection.structure.sections.flatMap(section => section.phrases.flatMap(phrase =>
    [phrase.melody, phrase.bass, phrase.harmony, ...phrase.lyrics].flatMap(item => item ? [[item.start, phrase] as const] : []))))
  let lyricLocations: Array<{ start: number; end: number; measure: number }> | undefined
  const locateLyric = (start: number, end: number) => {
    if (!lyricLocations) {
      const lyricsByEvent = (interaction ??= deriveScoreInteraction(document)).lyricsByEvent
      lyricLocations = melody.flatMap(measure => {
        const number = numbers.get(measure)
        return number === undefined ? [] : measure.events.flatMap(event => (lyricsByEvent.get(event) ?? [])
          .map(lyric => ({ start: lyric.sourceStart, end: lyric.sourceEnd, measure: number })))
      })
    }
    return lyricLocations.filter(item => item.start < end && start < item.end).map(item => item.measure)
  }
  return diagnostics.map(diagnostic => {
    if (!diagnostic.range) return diagnostic
    const offset = diagnostic.range.start
    const line = projection.syntaxTree.lines.find(line => line.start <= offset && offset <= line.end)
    const location: NonNullable<ScoreDiagnostic['location']> = { line: line?.line ?? source.slice(0, offset).split('\n').length }
    const row = rows.find(row => row.start <= offset && offset <= row.end)
    if (row) {
      const phrase = phrasesByStart.get(row.contentStart)
      const melodyRow = phrase?.melody
      const measures = melodyRow ? forRow(melodyRow.start, melodyRow.start + melodyRow.text.length) : forRow(row.contentStart, row.end)
      if (row.kind === 'lyrics' || row.kind === 'harmony') {
        const targets = row.kind === 'lyrics' ? measures.filter(measure => measure.events.length > 0) : measures
        const bars = row.kind === 'lyrics' ? lyricBarOffsets(row.content) : row.tokens.filter(token => token.kind === 'bar').map(token => token.start - row.contentStart)
        const local = bars.filter(bar => row.contentStart + bar < offset).length
        location.measure = numbers.get(targets[local]!)
        if (diagnostic.range.end >= row.end && targets.length > local + 1) location.measureEnd = numbers.get(targets.at(-1)!)
        if (row.kind === 'lyrics' && !bars.length) {
          const mapped = diagnostic.code === 'M3N_LYRIC_ALIGNMENT' ? [] : locateLyric(diagnostic.range.start, diagnostic.range.end)
          if (mapped.length) {
            location.measure = Math.min(...mapped)
            location.measureEnd = Math.max(...mapped)
          } else {
            // An unassigned item has no unique target; report the phrase range.
            location.measureEnd = numbers.get(targets.at(-1)!)
          }
        }
      } else {
        const staffMeasures = row.kind === 'bass' ? document.parts.get('score')?.bass ?? [] : melody
        const localMeasures = staffMeasures.filter(measure => measure.events.some(event => event.sourceStart >= row.contentStart && event.sourceStart < row.end)
          || measure.barEnd !== undefined && measure.barEnd > row.contentStart && measure.barEnd <= row.end)
        const measure = localMeasures.find(measure => (measure.barEnd ?? row.end) >= offset) ?? localMeasures.at(-1)
        location.measure = row.kind === 'bass' && measure ? numbers.get(melody[staffMeasures.indexOf(measure)]!) : numbers.get(measure!)
      }
    }
    const related = diagnostic.related?.map(item => {
      const located = locateScoreDiagnostics([{ code: 'M3N_RELATED', severity: 'error', message: item.message, range: item.range }], source, document, projection, interaction)[0]!
      return { ...item, message: formatScoreDiagnostic(located) }
    })
    const located: ScoreDiagnostic = { ...diagnostic, location, ...(related ? { related } : {}) }
    return { ...located, message: formatScoreDiagnostic(located) }
  })
}
