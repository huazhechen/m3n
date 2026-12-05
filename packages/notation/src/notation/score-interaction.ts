import { assertScoreSemantics, scoreInstrumentalEvents, type ScoreSemantics } from './score-semantics.js'
import { indexSourceRanges, sourceRangesCovering } from './source-range-index.js'
import type { ScoreDocument, ScoreEvent, ScoreMeasure, ScoreLyricSyllable } from './score-document.js'
import { scoreEventIds } from '../score-event-ids.js'
import { measurePlaybackPasses, parsePassRange } from './repeats.js'
import { scoreEventSuccessors } from './ending-connections.js'

export type ScoreEventLyric = ScoreLyricSyllable & { n: string; verseIndex: number; passes?: ReadonlySet<number> }

export type ScoreSourceRange = { xmlId: string; sourceStart: number; sourceEnd: number }

/** Renderer-independent event/lyric interaction data. No XML is produced. */
export function deriveScoreInteraction(document: ScoreDocument, semantics?: ScoreSemantics): {
  lyricsByEvent: Map<ScoreEvent, ScoreEventLyric[]>; sourceMap: ScoreSourceRange[]
} {
  assertScoreSemantics(document, semantics)
  if (semantics?.interaction) return semantics.interaction
  const lyricsByEvent = new Map<ScoreEvent, ScoreEventLyric[]>()
  const lyricSyllables = document.lyrics.map((block, index) => {
    const numericRange = /^\d+$/.test(block.range)
    const passRange = block.sharedPasses || block.range || block.phrasePasses
    const passes = passRange ? parsePassRange(passRange) : undefined
    const displayPass = !numericRange && passes?.size === 1 ? [...passes][0] : undefined
    return {
      index,
      visible: block.syllables.some(syllable => syllable.kind === 'text' && syllable.text.replaceAll('~', '').trim() !== ''),
      n: numericRange ? block.range : String(displayPass ?? 1),
      verseIndex: numericRange ? Number(block.range) : displayPass ?? 1,
      targetStart: block.targetStart,
      targetEnd: block.targetEnd,
      passes,
      syllables: block.syllables.map((syllable) => ({
        ...syllable,
        passes,
      })),
    }
  })
  const lyricIndex = indexSourceRanges(lyricSyllables, block => ({ start: block.targetStart ?? -Infinity, end: block.targetEnd ?? Infinity }))
  const melodyIndices = lyricSyllables.map(() => 0)
  const lyricPassesByMeasure = new Map<ScoreMeasure, Set<number>>()
  for (const part of document.parts.values()) {
    for (const [measure, passes] of measurePlaybackPasses(part.melody, semantics)) lyricPassesByMeasure.set(measure, passes)
  }
  const instrumental = scoreInstrumentalEvents(document, semantics)
  let endingLyricIndex: typeof lyricIndex | undefined
  const compactLyricRowsInEnding = new Set<ScoreMeasure>()
  for (const part of document.parts.values()) {
    if (!part.melody.some((measure, index) => index > 0 && measure.ending && part.melody[index - 1]?.ending && measure.ending !== part.melody[index - 1]?.ending)) continue
    endingLyricIndex ??= indexSourceRanges(lyricSyllables, block => ({ start: block.targetStart ?? -Infinity, end: block.targetStart === undefined ? Infinity : block.targetEnd ?? Infinity }))
    const laterMultipleRows = new Array<boolean>(part.melody.length + 1).fill(false)
    for (let at = part.melody.length - 1; at >= 0; at--) {
      const measure = part.melody[at]!
      laterMultipleRows[at] = laterMultipleRows[at + 1]! || !measure.ending && measure.events.some(event =>
        sourceRangesCovering(endingLyricIndex!, event.sourceStart).some(block => block.verseIndex > 1))
    }
    for (let index = 1; index < part.melody.length; index += 1) {
      const ending = part.melody[index]
      const previous = part.melody[index - 1]
      if (!ending?.ending || !previous?.ending || ending.ending === previous.ending) continue
      const laterCommonUsesMultipleRows = laterMultipleRows[index]
      if (laterCommonUsesMultipleRows) continue
      for (let endingIndex = index; part.melody[endingIndex]?.ending === ending.ending; endingIndex += 1) {
        compactLyricRowsInEnding.add(part.melody[endingIndex]!)
      }
    }
  }

  for (const part of document.parts.values()) {
    const tiedTargets = new Set([...scoreEventSuccessors(part.melody)].flatMap(([event, targets]) => event.tie ? targets : []))
    for (const measure of part.melody) {
      for (const event of measure.events) {
        const lyricSlots = event.kind === 'tuplet'
          ? event.pitches.flatMap((pitch, slot) => pitch === '0' ? [] : [slot])
          : [0]
        const measurePasses = measure ? lyricPassesByMeasure.get(measure) : undefined
        const lyricBlocksAtEvent = sourceRangesCovering(lyricIndex, event.sourceStart).filter(block =>
          !block.passes || !measurePasses || [...measurePasses].some(pass => block.passes?.has(pass)))
        const textRowsAtEvent = new Set(lyricBlocksAtEvent.filter(block => block.visible).map(block => block.verseIndex))
        const activeLyricBlocks = lyricBlocksAtEvent.filter((block) => textRowsAtEvent.has(block.verseIndex))
        const hasLyricTarget = event.kind !== 'rest' && !instrumental.has(event)
        const assignedLyrics = hasLyricTarget
          ? activeLyricBlocks.flatMap((block) => lyricSlots.map((slot) => {
            const index = block.index
            const lyricIndex = melodyIndices[index] ?? 0
            const lyric = block.syllables[lyricIndex]
            const tiedTarget = (slot === 0 && tiedTargets.has(event)) || !!event.tupletTies?.includes(slot - 1)
            if (!lyric || lyric.forceTiedTarget !== tiedTarget) return []
            melodyIndices[index] = lyricIndex + 1
            return { ...lyric, n: block.n, verseIndex: block.verseIndex }
          }).flat())
          : []
        const lyrics = hasLyricTarget
          ? activeLyricBlocks.flatMap((block) => {
            const matched = assignedLyrics.filter((lyric) => lyric.verseIndex === block.verseIndex)
            if (matched.length > 0) return matched
            return [{
              text: '',
              sourceStart: event.sourceStart,
              sourceEnd: event.sourceEnd,
              forceTiedTarget: false,
              kind: 'placeholder' as const,
              underlined: false,
              n: block.n,
              verseIndex: block.verseIndex,
              passes: block.passes,
            }]
          })
          : []
        if (hasLyricTarget && !measure?.ending) {
          const occupiedRows = new Set(lyrics.map((lyric) => lyric.verseIndex))
          const partLyricRowCount = Math.max(0, ...textRowsAtEvent)
          for (let row = 1; row <= partLyricRowCount; row += 1) {
            if (occupiedRows.has(row)) continue
            lyrics.push({
              text: '',
              sourceStart: event.sourceStart,
              sourceEnd: event.sourceEnd,
              forceTiedTarget: false,
              kind: 'placeholder',
              underlined: false,
              n: String(row),
              verseIndex: row,
              passes: undefined,
            })
          }
          lyrics.sort((left, right) => left.verseIndex - right.verseIndex)
        }
        if (measure && compactLyricRowsInEnding.has(measure)) {
          const visualRows = new Map<number, number>()
          for (const lyric of lyrics) {
            const row = visualRows.get(lyric.verseIndex) ?? visualRows.size + 1
            visualRows.set(lyric.verseIndex, row)
            lyric.n = String(row)
            lyric.verseIndex = row
          }
        }
        lyricsByEvent.set(event, lyrics)
      }
    }
  }
  const ids = scoreEventIds(document, semantics)
  const sourceMap: ScoreSourceRange[] = []
  const hasBassStaff = [...document.parts.values()].some(part => part.bass.some(measure => measure.events.length > 0))
  for (const part of document.parts.values()) {
    const count = Math.max(part.melody.length, hasBassStaff ? part.bass.length : 0)
    for (let index = 0; index < count; index += 1) {
      for (const measure of [part.melody[index], ...(hasBassStaff ? [part.bass[index]] : [])]) {
        for (const event of measure?.events ?? []) {
          const xmlId = ids.get(event)!
          sourceMap.push({ xmlId, sourceStart: event.sourceStart, sourceEnd: event.sourceEnd })
          if (event.kind === 'tuplet') event.pitches.forEach((_, slot) => sourceMap.push({ xmlId: `${xmlId}-n${slot + 1}`, sourceStart: event.sourceStart, sourceEnd: event.sourceEnd }))
          for (const lyric of lyricsByEvent.get(event) ?? []) sourceMap.push({ xmlId, sourceStart: lyric.sourceStart, sourceEnd: lyric.sourceEnd })
        }
      }
    }
  }
  const result = { lyricsByEvent, sourceMap }
  if (semantics) semantics.interaction = result
  return result
}
export type ScoreInteraction = ReturnType<typeof deriveScoreInteraction>
