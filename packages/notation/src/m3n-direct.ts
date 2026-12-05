import { decodeM3NText, M3N_INTERVAL_DIRECTIVES, M3N_DYNAMIC_DIRECTIVES, M3N_POSTFIX_DIRECTIVES, m3nDirectiveDefinitions, isM3NDirectiveParameterValid } from './notation/directives.js'
import { m3nIntervalCloseIndex } from './notation/intervals.js'
import { parseM3NGrace, parseM3NGroupPitches, parseM3NTupletPitches } from './notation/m3n-groups.js'
import { durationInBeats, keyModeIntervals, parseKey, parseKeyWithOctave, parseM3NNote } from './notation/m3n-primitives.js'
import { projectM3NDocument, type M3NDocumentProjection, type M3NDocumentStructure } from './notation/m3n-document.js'
import type { M3NToken } from './notation/m3n-tokens.js'
import { parseLyricItems } from './notation/lyrics.js'
import { parsePassRange, measurePlaybackPasses, hasVisitEndings, type PlaybackNavigation } from './notation/repeats.js'
import type { ScoreDocument, ScoreEvent, ScoreInterval, ScoreLyricBlock, ScoreMeasure, ScorePart } from './notation/score-document.js'
import { documentSettings } from './notation/document-settings.js'
import { harmonyTokens, parseHarmonySymbol } from './notation/harmony-syntax.js'
import { endingPhrases, endingSlurBranches, type EndingPhrase } from './notation/ending-connections.js'
type DirectSettingEvent = {
  beats: number
  kind: 'key' | 'meter' | 'tempo'
  value: string
}

function duration(depth: number, carets = 0, dots = 0) {
  return durationInBeats(depth, carets, dots)
}

function parseBody(
  tokens: readonly M3NToken[],
  staff: 'melody' | 'bass',
  parts: Map<string, ScorePart>,
  initialKey: string,
  initialMeterCount: number,
  initialMeterUnit: number,
  initialTempo: number,
  intervals: ScoreInterval[],
  settingEvents: DirectSettingEvent[] = [],
  inheritedSettingEvents: DirectSettingEvent[] = [],
  phrasePasses: ReadonlyArray<{ start: number; end: number; passes: string }> = [],
  phrases: readonly EndingPhrase[] = [],
) {
  let depth = 0
  let currentKey = initialKey
  let currentKeyPasses: string[] | undefined
  let currentKeyPassOctaves: number[] | undefined
  const setKey = (value: string) => {
    const keys = value.split(',').map(key => parseKeyWithOctave(key.trim()))
    currentKey = keys.length > 1 ? keys[0]!.key : value.trim()
    currentKeyPasses = keys.length > 1 ? keys.map(entry => entry.key) : undefined
    currentKeyPassOctaves = keys.length > 1 && keys.some(entry => entry.octave !== undefined)
      ? keys.map(entry => entry.octave ?? 4) : undefined
  }
  setKey(initialKey)
  let currentMeterCount = initialMeterCount
  let currentMeterUnit = initialMeterUnit
  let currentTempo = initialTempo
  let activeEnding: string | undefined
  let currentDynamic: string | undefined
  let dynamicChanged = false
  let currentChord: string | undefined
  let chordChanged = false
  let pendingPrefix: 'sfz' | undefined
  let pendingText: string | undefined
  let pendingExpression: string | undefined
  let lastEvent: ScoreEvent | undefined
  let pendingRepeatEnd: ScoreMeasure | undefined
  let lastBarLine: number | undefined
  let elapsedBeats = 0
  let inheritedSettingIndex = 0
  const structureStack: Array<{ name: string; interval: ScoreInterval }> = []
  const advanceBranches = endingSlurBranches<typeof structureStack[number]>(phrases, item => ({ ...item, interval: { ...item.interval } }),
    (item, phrase) => {
      if (item.interval.endStart === undefined) return
      const origin = item.interval.branch?.origin ?? item.interval.id
      // First branch keeps the original identity; siblings get independent endpoints.
      if (!intervals.includes(item.interval)) {
        item.interval.id = intervals.length + 1
        intervals.push(item.interval)
      }
      item.interval.branch = { start: phrase.start, sharedEnd: item.interval.endStart, origin }
    })

  const getPart = () => {
    let part = parts.get('score')
    if (!part) {
      part = { melody: [{ events: [] }], bass: [{ events: [] }] }
      parts.set('score', part)
    }
    return part
  }
  const measures = () => getPart()[staff]
  const measure = () => measures().at(-1) as ScoreMeasure
  const syncActiveEnding = (sourceStart: number) => {
    activeEnding = phrasePasses.find((phrase) => phrase.start <= sourceStart && sourceStart < phrase.end)?.passes
  }
  const ensureEndingMeasure = () => {
    const current = measure()
    if (current.events.length > 0 && current.ending !== activeEnding) {
      measures().push({ events: [], ending: activeEnding })
    } else if (current.events.length === 0) {
      current.ending = activeEnding
    }
  }
  const add = (event: ScoreEvent) => {
    syncActiveEnding(event.sourceStart)
    ensureEndingMeasure()
    event.dynamic = dynamicChanged ? currentDynamic : undefined
    event.chord = chordChanged ? currentChord : undefined
    event.prefix = pendingPrefix
    if (event.kind !== 'rest') {
      event.text = pendingText
      pendingText = undefined
      event.expression = pendingExpression
      pendingExpression = undefined
    }
    event.octaveShift = structureStack.reduce((shift, item) => {
      const kind = item.interval.kind
      return kind === '8va' ? shift + 1 : kind === '8vb' ? shift - 1 : shift
    }, 0)
    event.meterCount = currentMeterCount
    event.meterUnit = currentMeterUnit
    event.tempo = currentTempo
    event.navigation = []
    for (const { interval: item } of structureStack) {
      item.start ??= event.sourceStart
      item.end = event.sourceEnd
      item.endStart = event.sourceStart
    }
    measure().events.push(event)
    elapsedBeats += event.beats
    lastEvent = event
    pendingPrefix = undefined
    dynamicChanged = false
    chordChanged = false
  }

  const applyInheritedSettings = () => {
    while (inheritedSettingIndex < inheritedSettingEvents.length) {
      const event = inheritedSettingEvents[inheritedSettingIndex]
      if (!event) break
      if (event.beats > elapsedBeats) break
      if (event.kind === 'key') setKey(event.value)
      if (event.kind === 'meter') {
        const [count, unit] = event.value.split('/').map(Number)
        if (count !== undefined && unit !== undefined) {
          currentMeterCount = count
          currentMeterUnit = unit
        }
      }
      if (event.kind === 'tempo') currentTempo = Number(event.value)
      inheritedSettingIndex += 1
    }
  }

  for (const token of tokens) {
    advanceBranches(token.start, structureStack)
    const sourceStart = token.start
    const sourceEnd = token.end
    if (token.kind === 'space' || token.kind === 'comment') continue
    if (token.kind === 'attribute') {
      const value = token.content ?? ''
      const repeatCount = /^x(\d+)$/.exec(value)
      if (repeatCount && pendingRepeatEnd) {
        pendingRepeatEnd.repeatCount = Number(repeatCount[1])
        pendingRepeatEnd = undefined
        continue
      }
      pendingRepeatEnd = undefined
      if (value.startsWith('key=')) {
        setKey(value.slice(4))
        if (staff === 'melody') settingEvents.push({ beats: elapsedBeats, kind: 'key', value: value.slice(4) })
      }
      if (value.startsWith('key=') && currentChord) chordChanged = true
      const meter = /^(\d+)\/(\d+)$/.exec(value)
      if (meter) {
        currentMeterCount = Number(meter[1])
        currentMeterUnit = Number(meter[2])
        if (staff === 'melody') settingEvents.push({ beats: elapsedBeats, kind: 'meter', value: `${currentMeterCount}/${currentMeterUnit}` })
      }
      const tempo = /^(\d+)qpm$/.exec(value)
      if (tempo) {
        currentTempo = Number(tempo[1])
        if (staff === 'melody') settingEvents.push({ beats: elapsedBeats, kind: 'tempo', value: String(currentTempo) })
      }
      const multiRest = /^rest=(\d+)$/.exec(value)
      if (multiRest) {
        applyInheritedSettings()
        syncActiveEnding(sourceStart)
        ensureEndingMeasure()
        measure().multiRest = Number(multiRest[1])
        measure().multiRestState = { key: currentKey, ...(currentKeyPasses ? { keyPasses: currentKeyPasses } : {}), ...(currentKeyPassOctaves ? { keyPassOctaves: currentKeyPassOctaves } : {}), meterCount: currentMeterCount, meterUnit: currentMeterUnit, tempo: currentTempo }
        elapsedBeats += Number(multiRest[1]) * currentMeterCount * 4 / currentMeterUnit
      }
      if (value === 'interlude') {
        applyInheritedSettings()
        syncActiveEnding(sourceStart)
        ensureEndingMeasure()
        measure().interlude = true
        measure().multiRestState = { key: currentKey, ...(currentKeyPasses ? { keyPasses: currentKeyPasses } : {}), ...(currentKeyPassOctaves ? { keyPassOctaves: currentKeyPassOctaves } : {}), meterCount: currentMeterCount, meterUnit: currentMeterUnit, tempo: currentTempo }
        lastEvent = undefined
      }
      if (value === 'br') {
        const current = measure()
        if (current.events.length === 0) current.breakBefore = true
        else current.breakAfter = true
      }
      const separator = value.indexOf('=')
      const directiveName = separator < 0 ? value : value.slice(0, separator)
      const directiveValue = separator < 0 ? undefined : value.slice(separator + 1)
      const intervalDefinition = m3nDirectiveDefinitions.get(directiveName)
      if (M3N_INTERVAL_DIRECTIVES.has(directiveName) && isM3NDirectiveParameterValid(directiveName, directiveValue)) {
        const kind = intervalDefinition?.canonical ?? directiveName
        const interval: ScoreInterval = { id: intervals.length + 1, staff, kind: kind as ScoreInterval['kind'] }
        if (directiveValue === 'text') interval.display = 'text'
        if (intervalDefinition?.parameter === 'positive-integer') interval.tempoTarget = Number(directiveValue)
        intervals.push(interval)
        structureStack.push({ name: directiveName, interval })
        lastEvent = undefined
      } else if (M3N_DYNAMIC_DIRECTIVES.has(value)) {
        currentDynamic = value
        dynamicChanged = true
        lastEvent = undefined
      } else if (value.startsWith('chord=')) {
        currentChord = value.slice(6)
        chordChanged = true
        lastEvent = undefined
      } else if (value.startsWith('expression=')) {
        pendingExpression = decodeM3NText(value.slice(11)).value
      } else if (value.startsWith('text=')) {
        pendingText = decodeM3NText(value.slice(5)).value
      } else if (value === 'sfz') {
        pendingPrefix = 'sfz'
        lastEvent = undefined
      } else if (/^(?:segno|ds|dc|fine|tocoda|coda)$/.test(value)) {
        const navigation = value as PlaybackNavigation
        // To Coda after a barline is an exit from the completed bar;
        // Coda is an onset belonging to the following bar.
        const current = measure()
        const previous = measures().at(-2)
        const target = navigation === 'tocoda' && !current.events.length && !current.multiRest && !current.interlude && previous ? previous : current
        target.navigation ??= []
        target.navigation.push(navigation)
      } else if (M3N_POSTFIX_DIRECTIVES.has(value) || parseM3NGrace(value)) {
        if (lastEvent) lastEvent.postfixes.push(value)
      } else if (value === '/' || value.startsWith('/')) {
        const named = value.slice(1)
        const index = m3nIntervalCloseIndex(structureStack, named)
        const closed = index >= 0 ? structureStack.splice(index, 1)[0]?.interval : undefined
        if (closed?.tempoTarget !== undefined) {
          currentTempo = closed.tempoTarget
          if (staff === 'melody') settingEvents.push({ beats: elapsedBeats, kind: 'tempo', value: String(currentTempo) })
        }
        lastEvent = undefined
      }
      continue
    }
    if (token.kind === 'bar') {
      const current = measure()
      const value = token.raw
      const previous = measures().at(-2)
      const redundantPhraseBar = /^(?:\|\|\||\|\||\|)$/.test(value)
        && current.events.length === 0 && !current.multiRest && !current.interlude
        && previous?.barEnd !== undefined && lastBarLine !== undefined && token.line > lastBarLine
      if (redundantPhraseBar) {
        lastBarLine = token.line
        continue
      }
      if (value === '||:' && current.events.length === 0 && !current.multiRest && !current.interlude) {
        current.left = 'rptstart'
        lastBarLine = token.line
        continue
      }
      current.right = value.startsWith(':||') ? 'rptend'
        : value.includes('|||') ? 'end'
          : value === '||' ? 'dbl' : 'single'
      current.barEnd = sourceEnd
      pendingRepeatEnd = value.startsWith(':||') ? current : undefined
      const next: ScoreMeasure = { events: [], ending: activeEnding }
      if (value === '||:' || value === ':||:') next.left = 'rptstart'
      measures().push(next)
      lastBarLine = token.line
      lastEvent = undefined
      continue
    }
    if (token.kind === 'open-paren') {
      pendingRepeatEnd = undefined
      depth += 1
      continue
    }
    if (token.kind === 'close-paren') {
      pendingRepeatEnd = undefined
      depth = Math.max(0, depth - 1)
      continue
    }
    const group = token.kind === 'group' ? /^\[([^\]:]+):([^\]]+)\](\^*)(\.*)(~?)/.exec(token.raw) : null
    if (group !== null) {
      applyInheritedSettings()
      pendingRepeatEnd = undefined
      const mode = group[2]?.trim() ?? ''
      const tuplet = mode === 'h' ? null : parseM3NTupletPitches(group[1] ?? '')
      const pitches = mode === 'h' ? parseM3NGroupPitches(group[1] ?? '') ?? [] : tuplet?.pitches ?? []
      if (pitches.length > 0) {
        const first = parseM3NNote(pitches[0] ?? '')
        const carets = group[3] ?? ''
        const dots = group[4] ?? ''
        const groupBeats = duration(depth, (first?.carets.length ?? 0) + carets.length, (first?.dots.length ?? 0) + dots.length)
        add({
          sourceStart,
          sourceEnd,
          kind: mode === 'h' ? 'chord' : 'tuplet',
          pitches,
          key: currentKey, ...(currentKeyPasses ? { keyPasses: currentKeyPasses } : {}), ...(currentKeyPassOctaves ? { keyPassOctaves: currentKeyPassOctaves } : {}),
          beats: mode === 'h' ? groupBeats : (Number(mode) || pitches.length - 1) * duration(depth, carets.length, dots.length),
          tie: mode === 'h' ? Boolean(group[5]) : Boolean(tuplet?.tiesFromLast),
          tieFromTupletIndex: tuplet?.tiesFromLast ? pitches.length - 1 : undefined,
          ...(tuplet?.internalTies.length ? { tupletTies: tuplet.internalTies } : {}),
          ...(tuplet?.internalSlurs.length ? { tupletSlurs: tuplet.internalSlurs } : {}),
          postfixes: [],
          navigation: [],
          octaveShift: 0,
          tuplet: mode === 'h' ? undefined : {
            num: pitches.length,
            numbase: Number(mode) || pitches.length - 1,
            unitBeats: duration(depth, carets.length, dots.length),
          },
        })
      }
      continue
    }
    const noteToken = token.kind === 'note' ? token.raw : undefined
    const note = noteToken ? parseM3NNote(noteToken) : null
    if (note && noteToken) {
      applyInheritedSettings()
      pendingRepeatEnd = undefined
      add({
        sourceStart,
        sourceEnd,
        kind: note.degreeRaw === '0' ? 'rest' : 'note',
        pitches: note.degreeRaw === '0' || note.degreeRaw === 'X' ? [] : [noteToken.replace(/[\^.~]+$/g, '')],
        ...(note.degreeRaw === 'X' ? { unpitched: true as const } : {}),
        key: currentKey, ...(currentKeyPasses ? { keyPasses: currentKeyPasses } : {}), ...(currentKeyPassOctaves ? { keyPassOctaves: currentKeyPassOctaves } : {}),
        beats: duration(depth, note.carets.length, note.dots.length),
        tie: Boolean(note.tie),
        postfixes: [],
        navigation: [],
        octaveShift: 0,
      })
      continue
    }
  }

  const trailing = measure()
  const previous = measures().at(-2)
  const trailingEndNavigation = trailing.events.length === 0 && !trailing.multiRest && !trailing.interlude
    ? trailing.navigation?.filter((value) => value !== 'segno' && value !== 'coda') ?? []
    : []
  if (previous && trailingEndNavigation.length > 0) {
    previous.navigation ??= []
    previous.navigation.push(...trailingEndNavigation)
    trailing.navigation = trailing.navigation?.filter((value) => value === 'segno' || value === 'coda')
  }
}

export function m3nPitch(pitch: string, key: string) {
  const parsed = parseM3NNote(pitch)
  if (!parsed || parsed.degreeRaw === '0') return { pname: 'c', oct: 4, accid: '' }
  const letters = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
  const { tonic, mode } = parseKey(key)
  const keyTonicIndex = Math.max(0, letters.indexOf(tonic.charAt(0) || 'C'))
  // Minor uses la-based solfege: its relative major supplies numbered 1.
  const tonicIndex = mode === 'm' ? (keyTonicIndex + 2) % 7 : keyTonicIndex
  const degree = Number(parsed.degreeRaw)
  const letterIndex = (tonicIndex + degree - 1) % 7
  const natural = [0, 2, 4, 5, 7, 9, 11]
  const tonicPitch = (natural[keyTonicIndex] ?? 0) + (tonic.endsWith('#') ? 1 : tonic.endsWith('b') ? -1 : 0) + (mode === 'm' ? 3 : 0)
  const target = (tonicPitch + (keyModeIntervals(mode === 'm' ? '' : mode)[degree - 1] ?? 0) + 12) % 12
  const difference = (target - (natural[letterIndex] ?? 0) + 12) % 12
  const keyAccid = difference === 1 ? 's' : difference === 2 ? 'ss'
    : difference === 11 ? 'f' : difference === 10 ? 'ff' : ''
  const explicitOffset = parsed.accidentals === '##' ? 2 : parsed.accidentals.includes('#') ? 1
    : parsed.accidentals === 'bb' ? -2 : parsed.accidentals.includes('b') ? -1 : 0
  const explicitDifference = (difference + explicitOffset + 12) % 12
  const explicit = parsed.accidentals.includes('=') ? (keyAccid || 'n')
    : parsed.accidentals ? explicitDifference === 1 ? 's' : explicitDifference === 2 ? 'ss'
      : explicitDifference === 11 ? 'f' : explicitDifference === 10 ? 'ff' : 'n'
      : ''
  const octaveShift = [...parsed.octave].reduce((sum, value) => sum + (value === 'e' ? 1 : -1), 0)
  return {
    pname: (letters[letterIndex] ?? 'C').toLowerCase(),
    oct: (parseKeyWithOctave(key).octave ?? 4) + (letterIndex < tonicIndex ? 1 : 0) + octaveShift,
    accid: explicit === 'ss' ? 'x' : explicit,
    accidGes: explicit || keyAccid,
  }
}

function applyPhraseRows(document: ScoreDocument, structure: M3NDocumentStructure) {
  const score = document.parts.get('score')
  if (!score) return

  for (const section of structure.sections) for (const phrase of section.phrases) {
    if (!phrase.melody || !phrase.harmony) continue
    const melodyEnd = phrase.melody.start + phrase.melody.text.length
    const measures = score.melody.filter((measure) => measure.events.some((event) => (
      phrase.melody!.start <= event.sourceStart && event.sourceStart < melodyEnd
    )))
    for (const [measureIndex, harmony] of phrase.harmony.text.split(/\|+/).entries()) {
      const events = measures[measureIndex]?.events ?? []
      if (events.length === 0) continue
      let depth = 0
      let offset = 0
      for (const token of (harmony.split('//')[0] ?? '').matchAll(harmonyTokens())) {
        const value = token[0]
        if (value === '(') { depth += 1; continue }
        if (value === ')') { depth = Math.max(0, depth - 1); continue }
        if (!parseHarmonySymbol(value)) continue
        let elapsed = 0
        const target = events.find((event) => {
          const matches = elapsed + 1e-9 >= offset
          elapsed += event.beats
          return matches
        }) ?? events.at(-1)
        if (target) target.chord = value
        offset += (events[0]?.meterCount ?? document.meterCount) * 4 /
          (events[0]?.meterUnit ?? document.meterUnit) / 2 ** depth
      }
    }
  }

  const lyrics: ScoreLyricBlock[] = []
  for (const section of structure.sections) for (const phrase of section.phrases) {
    if (!phrase.melody) continue
    const blocksByLabel = new Map<string, ScoreLyricBlock>()
    const references: Array<{ label: string; target: string }> = []
    const phrasePasses = phrase.passes || undefined
    const phrasePassSet = phrasePasses ? parsePassRange(phrasePasses) : new Set<number>()
    const explicitSharedPasses = phrasePassSet.size > 1 ? [...phrasePassSet].sort((a, b) => a - b).join(',') : undefined
    for (const lyric of phrase.lyrics) {
      const reference = /^\{L(\d+)\}$/.exec(lyric.text.trim())
      if (reference) {
        references.push({ label: lyric.label, target: reference[1]! })
        continue
      }
      const block: ScoreLyricBlock = {
        range: lyric.label,
        mode: 'char',
        syllables: parseLyricItems(lyric.text, lyric.start),
        phrasePasses,
        sharedPasses: phrase.lyrics.length === 1 ? explicitSharedPasses : undefined,
        targetStart: phrase.melody.start,
        targetEnd: phrase.melody.start + phrase.melody.text.length,
      }
      blocksByLabel.set(lyric.label, block)
      lyrics.push(block)
    }
    for (const reference of references) {
      const target = blocksByLabel.get(reference.target)
      if (!target) continue
      const passes = new Set<number>([
        ...(target.sharedPasses ? parsePassRange(target.sharedPasses) : []),
        ...(target.range ? parsePassRange(target.range) : []),
        ...(reference.label ? parsePassRange(reference.label) : []),
        ...(phrasePasses && blocksByLabel.size === 1 ? parsePassRange(phrasePasses) : []),
      ])
      if (passes.size > 1) target.sharedPasses = [...passes].sort((a, b) => a - b).join(',')
    }
  }
  document.lyrics = lyrics

  for (const section of structure.sections) {
    const melody = section.phrases.find((phrase) => phrase.melody)?.melody
    if (!section.name || !melody) continue
    const melodyEnd = melody.start + melody.text.length
    const event = score.melody.flatMap((measure) => measure.events)
      .find((candidate) => melody.start <= candidate.sourceStart && candidate.sourceStart < melodyEnd)
    if (event) {
      event.sectionLabel = section.name
      if (section.breakAfterLabel) event.sectionLabelBreakAfter = true
    }
  }
}

export function parseM3NDocument(source: string, projection: M3NDocumentProjection = projectM3NDocument(source)): ScoreDocument {
  const { initialKeyPasses, ...settings } = documentSettings(projection.syntaxTree)
  const { key, meterCount, meterUnit, tempo: initialTempo } = settings
  const parts = new Map<string, ScorePart>()
  const intervals: ScoreInterval[] = []
  const settingEvents: DirectSettingEvent[] = []
  const phrases = projection.structure.sections.flatMap((section) => section.phrases)
  const melody = phrases.flatMap(phrase => phrase.melody?.tokens ?? [])
  const bass = phrases.flatMap(phrase => phrase.bass?.tokens ?? [])
  const phrasePasses = phrases.flatMap(phrase => phrase.melody && phrase.passes
    ? [{ start: phrase.melody.start, end: phrase.melody.start + phrase.melody.text.length, passes: phrase.passes }] : [])
  const melodyTokens = projection.structure.sections.length === 0 ? projection.syntaxTree.tokens : melody
  parseBody(melodyTokens, 'melody', parts, initialKeyPasses?.join(',') ?? key, meterCount, meterUnit, initialTempo, intervals, settingEvents, [], phrasePasses, endingPhrases(projection.structure, 'melody'))
  const bassPasses = phrases.flatMap(phrase => phrase.bass && phrase.passes
    ? [{ start: phrase.bass.start, end: phrase.bass.start + phrase.bass.text.length, passes: phrase.passes }] : [])
  if (bass.length > 0) parseBody(bass, 'bass', parts, initialKeyPasses?.join(',') ?? key, meterCount, meterUnit, initialTempo, intervals, [], settingEvents, bassPasses, endingPhrases(projection.structure, 'bass'))
  const document: ScoreDocument = {
    ...settings,
    paragraphs: phrases.flatMap((phrase, index) => phrase.melody
      ? [{ id: String(index), start: phrase.melody.start, end: phrase.melody.start + phrase.melody.text.length }]
      : []),
    lyrics: [],
    parts,
    intervals,
  }
  applyPhraseRows(document, projection.structure)
  if (document.order) {
    document.sections = projection.structure.sections.map((section, index, sections) => ({
      name: section.name,
      start: projection.syntaxTree.lines[section.line - 1]?.start ?? source.length,
      end: projection.syntaxTree.lines[(sections[index + 1]?.line ?? 0) - 1]?.start ?? source.length,
    }))
    // Count each section's internal repeats before applying outer visits.
    const visitsBySection = new Map(document.sections.map(section => {
      const measures = document.parts.get('score')?.melody.filter(measure => {
        const position = measure.events[0]?.sourceStart ?? (measure.barEnd === undefined ? undefined : measure.barEnd - 1)
        return position !== undefined && section.start <= position && position < section.end
      }) ?? []
      const visits = document.order!.filter(name => name === section.name).length
      return [section.name, hasVisitEndings(measures)
        ? measures.map(measure => measure.ending ? [...parsePassRange(measure.ending)].filter(pass => pass <= visits) : Array.from({length:visits}, (_, index) => index + 1))
        : [...measurePlaybackPasses(measures).values()].map(passes => Array.from({length:passes.size * visits}, (_, index) => index + 1))] as const
    }))
    const hasDynamics = document.intervals.some(interval => interval.kind === 'cresc' || interval.kind === 'decres')
      || [...document.parts.values()].some(part => [...part.melody, ...part.bass].some(measure => measure.events.some(event => event.dynamic)))
    for (const part of document.parts.values()) for (const measures of [part.melody, part.bass]) {
      let dynamic: string | undefined
      let previousSection: string | undefined
      let sectionMeasureIndex = 0
      for (const measure of measures) {
        const position = measure.events[0]?.sourceStart ?? (measure.barEnd === undefined ? undefined : measure.barEnd - 1)
        const section = document.sections.find(section => position !== undefined && section.start <= position && position < section.end)
        if (section) {
          measure.sectionName = section.name
          if (previousSection !== section.name) sectionMeasureIndex = 0
          measure.orderPasses = visitsBySection.get(section.name)?.[sectionMeasureIndex++] ?? [1]
        }
        for (const event of measure.events) {
          if (event === measure.events[0] && measure.sectionName !== previousSection) {
            event.dynamic ??= dynamic ?? (hasDynamics ? 'mf' : undefined)
          }
          dynamic = event.dynamic ?? dynamic
        }
        previousSection = measure.sectionName
      }
    }
  }
  return document
}
