import type { ScoreDocument, ScoreEvent, ScoreMeasure } from './score-document.js'
import type { ScoreDiagnostic } from './diagnostics.js'
import type { M3NDocumentStructure, M3NPhrase } from './m3n-document.js'
import { measurePlaybackPasses, parsePassRange } from './repeats.js'
import { scoreEventSuccessors } from './ending-connections.js'
import { parseLyricItems, lyricBarOffsets } from './lyrics.js'
import { hasForcedLyricOutsideTiedTarget } from '../m3n-lyric-alignment.js'
import { m3nChord } from '../m3n-harmony.js'
import { harmonyTokens } from './harmony-syntax.js'
import { scoreInstrumentalEvents, type ScoreSemantics } from './score-semantics.js'
import { indexSourceRanges, sourceRangesWithin } from './source-range-index.js'
import { sourceDiagnostic, phraseDiagnostic } from './source-diagnostics.js'

/** Task-scoped lookup preserves original event and measure ordering, including
 * duplicate source positions and measures spanning more than one phrase. */
export function preparePhraseValidation(document: ScoreDocument, semantics?: ScoreSemantics) {
  const melody = document.parts.get('score')?.melody ?? []
  const owners = new Map<ScoreEvent, ScoreMeasure>()
  const melodyEvents = melody.flatMap(measure => measure.events.map(event => { owners.set(event, measure); return event }))
  const range = (event: ScoreEvent) => ({ start: event.sourceStart, end: event.sourceStart })
  const melodyIndex = indexSourceRanges(melodyEvents, range)
  const allIndex = indexSourceRanges([...document.parts.values()].flatMap(part => part.melody.flatMap(measure => measure.events)), range)
  const measureOrder = new Map(melody.map((measure, index) => [measure, index]))
  const tiedTargets = new Set([...scoreEventSuccessors(melody)].flatMap(([event, targets]) => event.tie ? targets : []))
  const instrumental = scoreInstrumentalEvents(document, semantics)
  const hasCoda = melody.some(measure => measure.navigation?.includes('tocoda'))
  const eventsFor = (phrase: M3NPhrase, all = false) => {
    const row = phrase.melody
    if (!row) return []
    return sourceRangesWithin(all ? allIndex : melodyIndex, row.start, row.start + row.text.length)
      .filter(event => event.sourceStart < row.start + row.text.length)
  }
  const measuresFor = (phrase: M3NPhrase) => [...new Set(eventsFor(phrase).map(event => owners.get(event)!))]
    .sort((a, b) => measureOrder.get(a)! - measureOrder.get(b)!)
  return { eventsFor, measuresFor, measureOrder, tiedTargets, instrumental, hasCoda }
}

type StrictLyricTarget = { tied: boolean }
type StrictLyricMeasureTargets = StrictLyricTarget[][]

type LyricMeasure = { text: string; start: number }

function lyricMeasures(text: string, start: number): LyricMeasure[] | null {
  const bars = lyricBarOffsets(text)
  if (!bars.length) return null
  const measures: LyricMeasure[] = []
  let measureStart = 0
  for (const index of [...bars, text.length]) {
    const raw = text.slice(measureStart, index)
    const leading = raw.length - raw.trimStart().length
    measures.push({ text: raw.trim(), start: start + measureStart + leading })
    measureStart = index + 1
  }
  return measures
}

function validateLyricMeasureAlignment(
  diagnostics: ScoreDiagnostic[],
  phrase: M3NPhrase,
  pass: number,
  lyric: { text: string; start: number },
  measureTargets: StrictLyricMeasureTargets,
) {
  const parsedMeasures = lyricMeasures(lyric.text, lyric.start)
  if (!parsedMeasures) {
    const items = parseLyricItems(lyric.text, lyric.start)
    const passTargets = measureTargets.flat()
    const expected = passTargets.filter((target) => !target.tied).length + items.filter((item) => item.forceTiedTarget).length
    if (items.length !== expected) diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：歌词对位数量不匹配：乐句第 ${pass} 遍需要 ${expected} 项，实际 ${items.length} 项`, lyric, 'warning'))
    if (hasForcedLyricOutsideTiedTarget(items, passTargets)) diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：乐句第 ${pass} 遍的 +歌词项不位于延音目标`, lyric, 'warning'))
    return
  }
  // A terminal lyric bar may either close the row or represent a final empty
  // melody measure. It is decorative only when it would create an extra one.
  const measures = parsedMeasures.length > measureTargets.length && parsedMeasures.at(-1)?.text === ''
    ? parsedMeasures.slice(0, -1)
    : parsedMeasures
  if (measures.length !== measureTargets.length) {
    diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：乐句第 ${pass} 遍需要 ${measureTargets.length} 个歌词小节，实际 ${measures.length} 个`, lyric, 'warning'))
  }
  for (let index = 0; index < Math.max(measures.length, measureTargets.length); index += 1) {
    const measure = measures[index] ?? { text: '', start: lyric.start + lyric.text.length }
    const targets = measureTargets[index] ?? []
    const items = parseLyricItems(measure.text, measure.start)
    const expected = targets.filter((target) => !target.tied).length + items.filter((item) => item.forceTiedTarget).length
    if (items.length !== expected) diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：歌词第 ${index + 1} 小节对位数量不匹配：乐句第 ${pass} 遍需要 ${expected} 项，实际 ${items.length} 项`, measure, 'warning'))
    if (hasForcedLyricOutsideTiedTarget(items, targets)) diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：乐句第 ${pass} 遍歌词第 ${index + 1} 小节的 +歌词项不位于延音目标`, measure, 'warning'))
  }
}

export function phraseLyricTargets(document: ScoreDocument, structure: M3NDocumentStructure, sectionName: string, phrase: M3NPhrase, playbackPasses?: ReturnType<typeof measurePlaybackPasses>, preparation = preparePhraseValidation(document)) {
  const part = document.parts.get('score')
  if (!part || !phrase.melody) return new Map<number, StrictLyricMeasureTargets>()
  const start = phrase.melody.start
  const end = start + phrase.melody.text.length
  const passesByMeasure = playbackPasses ?? measurePlaybackPasses(part.melody)
  const targets = new Map<number, StrictLyricMeasureTargets>()
  const { tiedTargets, instrumental, hasCoda } = preparation
  let openingPasses: Set<number> | undefined
  let segnoInPhrase = false
  for (const measure of preparation.measuresFor(phrase)) {
    const passes = passesByMeasure.get(measure) ?? new Set([1])
    const belongsToPhrase = measure.events.some((event) => start <= event.sourceStart && event.sourceStart < end)
    if (belongsToPhrase && openingPasses === undefined) openingPasses = passes
    if (belongsToPhrase && (measure.navigation?.includes('segno') || measure.events.some((event) => event.navigation.includes('segno')))) {
      segnoInPhrase = true
    }
    const measureTargets = new Map<number, StrictLyricTarget[]>()
    if (belongsToPhrase) {
      for (const pass of passes) measureTargets.set(pass, [])
    }
    for (const event of measure.events) {
      const tied = tiedTargets.has(event)
      if (event.sourceStart < start || event.sourceStart >= end || event.kind === 'rest') continue
      if (instrumental.has(event)) continue
      const slots = event.kind === 'tuplet' ? event.pitches.flatMap((pitch, slot) => pitch === '0' ? [] : [slot]) : [0]
      for (const pass of passes) {
        const passTargets = measureTargets.get(pass) ?? []
        for (const slot of slots) passTargets.push({ tied: (tied && slot === 0) || !!event.tupletTies?.includes(slot - 1) })
        measureTargets.set(pass, passTargets)
      }
    }
    for (const [pass, currentTargets] of measureTargets) {
      const passMeasures = targets.get(pass) ?? []
      passMeasures.push(currentTargets)
      targets.set(pass, passMeasures)
    }
  }
  const section = structure.sections.find((candidate) => candidate.name === sectionName)
  const phraseIndex = section?.phrases.indexOf(phrase) ?? -1
  const contiguousHouses = (phrases: readonly M3NPhrase[]) => {
    if (!phrases[0]?.passes) return []
    const firstOrdinary = phrases.findIndex((candidate) => !candidate.passes)
    return firstOrdinary < 0 ? phrases : phrases.slice(0, firstOrdinary)
  }
  const precedingHouses = phrase.passes || !section || phraseIndex < 0
    ? []
    : contiguousHouses(section.phrases.slice(0, phraseIndex).reverse())
  const followingHouses = phrase.passes || !section || phraseIndex < 0 || precedingHouses.length > 0
    ? []
    : (() => {
      const following = section.phrases.slice(phraseIndex + 1)
      const firstHouse = following.findIndex((candidate) => Boolean(candidate.passes))
      return firstHouse < 0 ? [] : contiguousHouses(following.slice(firstHouse))
    })()
  const adjacentHouses = precedingHouses.length > 0 ? precedingHouses : followingHouses
  const housePassLimit = adjacentHouses.length === 0
    ? undefined
    : Math.max(...adjacentHouses.flatMap((candidate) => [...parsePassRange(candidate.passes)]))

  if (phrase.passes) {
    const fallbackTargets = targets.values().next().value ?? []
    return new Map([...parsePassRange(phrase.passes)]
      .sort((left, right) => left - right)
      .map((pass) => [pass, targets.get(pass) ?? fallbackTargets]))
  }

  // Playback passes are global so D.S. and alternate endings can share one
  // state machine. Lyric labels are deliberately local to a phrase.
  // Coda uses the actual itinerary, including visits that bypass all houses.
  const localTargets = new Map(
    [...targets.entries()]
      .filter(([pass]) => (housePassLimit === undefined || pass <= housePassLimit || segnoInPhrase
        || hasCoda)
        && (openingPasses === undefined || openingPasses.has(pass)))
      .sort(([left], [right]) => left - right)
      .map(([, measureTargets], index) => [index + 1, measureTargets]),
  )
  return localTargets
}

export function validatePhrasePlaybackPasses(document: ScoreDocument, structure: M3NDocumentStructure, playbackPasses?: ReturnType<typeof measurePlaybackPasses>, preparation = preparePhraseValidation(document)) {
  const diagnostics: ScoreDiagnostic[] = []
  const part = document.parts.get('score')
  if (!part) return diagnostics
  const passesByMeasure = playbackPasses ?? measurePlaybackPasses(part.melody)

  for (const section of structure.sections) {
    for (const phrase of section.phrases) {
      if (!phrase.melody) continue
      const measures = preparation.measuresFor(phrase)
      const firstPasses = [...(measures[0] ? passesByMeasure.get(measures[0]) ?? new Set([1]) : new Set([1]))].join(',')
      const mismatch = measures.findIndex((measure) => [...(passesByMeasure.get(measure) ?? new Set([1]))].join(',') !== firstPasses)
      const mismatchedMeasure = measures[mismatch]
      if (mismatchedMeasure && mismatch > 0) {
        diagnostics.push(phraseDiagnostic('M3N_PHRASE_PLAYBACK', `第 ${phrase.melody.line} 行，第 ${preparation.measureOrder.get(mismatchedMeasure)! + 1} 小节：同一乐句内的小节演奏次数必须一致`, phrase.melody))
      }
    }
  }
  return diagnostics
}

export function validatePhraseSpans(document: ScoreDocument, structure: M3NDocumentStructure, preparation = preparePhraseValidation(document)) {
  const diagnostics: ScoreDiagnostic[] = []
  const phrases = structure.sections.flatMap((section) => section.phrases
    .filter((phrase): phrase is M3NPhrase & { melody: NonNullable<M3NPhrase['melody']> } => Boolean(phrase.melody)))
  const phraseAt = (position: number) => phrases.findIndex((phrase) => (
    phrase.melody.start <= position && position <= phrase.melody.start + phrase.melody.text.length
  ))
  for (const phrase of phrases) {
    const events = preparation.eventsFor(phrase, true)
    if (events.at(-1)?.tie && phrase.passes) {
      diagnostics.push(phraseDiagnostic('M3N_PHRASE_SPAN', `第 ${phrase.melody.line} 行：延音不能跨越跳房子边界`, phrase.melody))
    }
  }

  for (const interval of document.intervals) {
    if (interval.staff !== 'melody' || interval.kind !== 'lg' || interval.start === undefined || interval.end === undefined || interval.branch) continue
    const startPhrase = phraseAt(interval.start)
    const endPhrase = phraseAt(interval.end)
    if (startPhrase >= 0 && endPhrase > startPhrase && Array.from(
      { length: endPhrase - startPhrase },
      (_, offset) => [phrases[startPhrase + offset], phrases[startPhrase + offset + 1]] as const,
    ).some(([left, right]) => left?.passes || right?.passes)) {
      const startingPhrase = phrases[startPhrase]
      if (startingPhrase) diagnostics.push(phraseDiagnostic('M3N_PHRASE_SPAN', `第 ${startingPhrase.melody.line} 行：连音不能跨越跳房子边界`, startingPhrase.melody))
    }
  }
  return diagnostics
}

export function validatePhraseHarmony(document: ScoreDocument, structure: M3NDocumentStructure, preparation = preparePhraseValidation(document)) {
  const diagnostics: ScoreDiagnostic[] = []
  const part = document.parts.get('score')
  if (!part) return diagnostics
  let pendingTie: { symbol: string; line: number } | undefined

  for (const section of structure.sections) {
    for (const phrase of section.phrases) {
      if (!phrase.melody || !phrase.harmony) continue
      const measures = preparation.measuresFor(phrase)
      const harmonyMeasures = (phrase.harmony.text.split('//')[0] ?? '').split(/\|+/)
      if (harmonyMeasures.at(-1)?.trim() === '') harmonyMeasures.pop()
      if (harmonyMeasures.length !== measures.length) {
        diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦行小节数量不匹配：旋律 ${measures.length} 小节，和弦 ${harmonyMeasures.length} 小节`, phrase.harmony))
      }

      for (const [measureIndex, source] of harmonyMeasures.entries()) {
        let depth = 0
        let beats = 0
        let cursor = 0
        let lastChord: string | undefined
        const tokenPattern = harmonyTokens('gy')
        while (cursor < source.length) {
          tokenPattern.lastIndex = cursor
          const match = tokenPattern.exec(source)
          if (!match) {
            const invalid = /^\S+/.exec(source.slice(cursor))?.[0] ?? source[cursor]!
            diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦符号非法：${invalid}`, phrase.harmony))
            cursor += invalid.length
            lastChord = undefined
            continue
          }
          cursor = tokenPattern.lastIndex
          const value = match[0]
          if (/^\s+$/.test(value)) continue
          if (value === '(') {
            depth += 1
            lastChord = undefined
            continue
          }
          if (value === ')') {
            if (depth === 0) diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦行圆括号关闭顺序错误`, phrase.harmony))
            else depth -= 1
            continue
          }
          if (value === '~') {
            if (!lastChord) diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦延续线必须紧跟和弦符号`, phrase.harmony))
            else pendingTie = { symbol: lastChord, line: phrase.harmony.line }
            lastChord = undefined
            continue
          }
          if (!m3nChord(value, 'C')) {
            diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦符号非法：${value}`, phrase.harmony))
            lastChord = undefined
            continue
          }
          if (pendingTie && pendingTie.symbol !== value) diagnostics.push(sourceDiagnostic('M3N_HARMONY', `第 ${pendingTie.line} 行：和弦延续线两端必须是相同和弦`))
          pendingTie = undefined
          lastChord = value
          const measure = measures[measureIndex]
          const capacity = measure?.events.reduce((sum, event) => sum + event.beats, 0) ?? 0
          beats += capacity / 2 ** depth
        }
        if (depth > 0) diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦行圆括号必须在同一小节内闭合`, phrase.harmony))
        const expected = measures[measureIndex]?.events.reduce((sum, event) => sum + event.beats, 0)
        if (expected !== undefined && Math.abs(beats - expected) > 1e-9) {
          diagnostics.push(phraseDiagnostic('M3N_HARMONY', `第 ${phrase.harmony.line} 行：和弦第 ${measureIndex + 1} 小节时值不匹配：旋律 ${expected} 拍，和弦 ${beats} 拍`, phrase.harmony))
        }
      }
    }
  }
  if (pendingTie) diagnostics.push(sourceDiagnostic('M3N_HARMONY', `第 ${pendingTie.line} 行：和弦延续线没有紧接的同和弦目标`))
  return diagnostics
}

export function validatePhraseLyrics(document: ScoreDocument, structure: M3NDocumentStructure, playbackPasses?: ReturnType<typeof measurePlaybackPasses>, preparation = preparePhraseValidation(document)) {
  const diagnostics: ScoreDiagnostic[] = []
  for (const section of structure.sections) {
    for (const phrase of section.phrases) {
      if (phrase.lyrics.length === 0) continue
      const targets = phraseLyricTargets(document, structure, section.name, phrase, playbackPasses, preparation)
      const rows = new Map(phrase.lyrics.map((row) => [row.label, row]))
      const generic = rows.get('')
      if (generic) {
        for (const [pass, passTargets] of targets) validateLyricMeasureAlignment(diagnostics, phrase, pass, generic, passTargets)
        continue
      }
      const requiredPasses = Math.max(0, ...targets.keys())
      for (const [pass, passTargets] of targets) {
        const row = rows.get(String(pass))
        if (!row) {
          diagnostics.push(sourceDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：乐句缺少 L${pass}: 歌词行`, undefined, 'warning'))
          continue
        }
        const reference = /^\{L(\d+)\}$/.exec(row.text.trim())
        const referenced = reference ? rows.get(reference[1] ?? '') : row
        if (reference && (!referenced || Number(reference[1]) >= pass)) {
          diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：L${pass}: 只能引用同一乐句中更早的编号歌词行`, row, 'warning'))
          continue
        }
        const lyric = { text: referenced?.text ?? '', start: referenced?.start ?? row.start }
        validateLyricMeasureAlignment(diagnostics, phrase, pass, lyric, passTargets)
      }
      for (const label of rows.keys()) {
        const pass = Number(label)
        if (targets.has(pass)) continue
        const row = rows.get(label)!
        if (phrase.passes) {
          diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：L${label}: 不属于该房子的遍次`, row, 'warning'))
        } else if (pass > requiredPasses) {
          diagnostics.push(phraseDiagnostic('M3N_LYRIC_ALIGNMENT', `第 ${phrase.line} 行：L${label}: 超出乐句实际演奏次数 ${requiredPasses}`, row, 'warning'))
        }
      }
    }
  }
  return diagnostics
}

