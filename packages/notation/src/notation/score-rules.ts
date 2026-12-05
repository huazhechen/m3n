import type { ScoreSemantics } from './score-semantics.js'
import { createScoreDiagnostic, type ScoreDiagnostic } from './diagnostics.js' 
import type { ScoreDocument, ScoreEvent, ScoreInterval, ScoreMeasure } from './score-document.js'
import { m3nPitch } from '../m3n-direct.js'
import { parseM3NNote } from './m3n-primitives.js'
import { parseM3NGrace, parseM3NGroupPitches } from './m3n-groups.js'
import { measurePlaybackPasses, orderedMeasureIndexes, playbackMeasureIndexes } from './repeats.js'
import { scoreEventSuccessors } from './ending-connections.js'

const EPSILON = 1e-9

function writtenMeasures(measures: readonly ScoreMeasure[]) {
  let count = measures.length
  while (count > 0) {
    const measure = measures[count - 1]
    if (measure && (measure.events.length > 0 || measure.multiRest || measure.interlude)) break
    count -= 1
  }
  return measures.slice(0, count)
}

function measureBeats(measure: ScoreMeasure) {
  return measure.events.reduce((total, event) => total + event.beats, 0)
}

function measureRange(measure: ScoreMeasure | undefined) {
  if (!measure) return undefined
  const first = measure.events[0]
  const last = measure.events.at(-1)
  const start = first?.sourceStart ?? Math.max(0, (measure.barEnd ?? 0) - 1)
  const end = measure.barEnd !== undefined && measure.barEnd >= start
    ? measure.barEnd
    : last?.sourceEnd ?? start
  return { start, end }
}

function sourceLine(source: string | undefined, offset: number | undefined) {
  if (!source || offset === undefined) return undefined
  return source.slice(0, offset).split('\n').length
}

/** Semantic rules that only require the normalized score model. */
function measureExpectedBeats(document: ScoreDocument, measure: ScoreMeasure) {
  const event = measure.events[0]
  const count = event?.meterCount ?? document.meterCount
  const unit = event?.meterUnit ?? document.meterUnit
  return count * 4 / unit
}

function validateMeasureDurations(document: ScoreDocument, measures: readonly ScoreMeasure[], source?: string) {
  const diagnostics: ScoreDiagnostic[] = []
  const report = (code: string, message: string, measure: ScoreMeasure, messageArgs: Record<string, number>) => {
    const range = measureRange(measure)
    const line = sourceLine(source, range?.start)
    const located = line === undefined ? message : `第 ${line} 行，${message}`
    diagnostics.push(createScoreDiagnostic({
      code,
      message: located,
      range,
      messageArgs: line === undefined ? messageArgs : { ...messageArgs, line },
    }))
  }
  const values = measures.map((measure, index) => ({
    measure,
    index,
    actual: measure.multiRest ? measureExpectedBeats(document, measure) : measureBeats(measure),
    expected: measureExpectedBeats(document, measure),
  }))
  const equal = (left: number, right: number) => Math.abs(left - right) <= EPSILON
  for (const value of values) {
    if (!value.measure.multiRest && !value.measure.interlude && value.actual > value.expected && !equal(value.actual, value.expected)) {
      report('M3N_METER_OVERFULL', `第 ${value.index + 1} 小节拍数超出：期望 ${value.expected} 拍，实际 ${value.actual} 拍`, value.measure,
        { measure: value.index + 1, expected: value.expected, actual: value.actual })
    }
  }
  if (values.length === 1) {
    const only = values[0]
    if (only && !only.measure.interlude && !equal(only.actual, only.expected)) {
      report('M3N_METER_INCOMPLETE_SINGLE', `第 1 小节：单个小节拍数必须满拍：期望 ${only.expected} 拍，实际 ${only.actual} 拍`, only.measure,
        { measure: 1, expected: only.expected, actual: only.actual })
    }
    return diagnostics
  }
  // Only self-contained sections and plain repeat spans may close their own
  // pickup. A non-repeated prelude before a closed repeat may also close its own
  // pickup. Additional joins at repeat boundaries are checked per visit below;
  // ordinary adjacency, navigation or houses alone do not establish a pair.
  const paired = new Set<typeof values[number]>()
  const invalidRepeatBoundary = new Set<typeof values[number]>()
  const partial = (value: typeof values[number]) => value.actual > 0 && value.actual < value.expected && !equal(value.actual, value.expected)
  const complement = (segment: typeof values) => {
    const start = segment[0], end = segment.at(-1)
    if (!start || !end || start === end) return false
    if (segment.some(({ measure }) => measure.ending || measure.interlude
      || measure.navigation?.length || measure.events.some(event => event.navigation.length))) return false
    if (!partial(start) || !partial(end) || !equal(start.expected, end.expected)
      || !equal(start.actual + end.actual, start.expected)) return false
    paired.add(start)
    paired.add(end)
    return true
  }
  const segments = document.order
    ? [...new Set(document.order)].map(name => values.filter(value => value.measure.sectionName === name))
    : [values]
  for (const segment of segments) {
    if (document.order) complement(segment)
    let repeatStart = 0
    for (let index = 0; index < segment.length; index += 1) {
      const value = segment[index]!
      if (value.measure.left === 'rptstart') repeatStart = index
      if (value.measure.right !== 'rptend') continue
      if (complement(segment.slice(repeatStart, index + 1))) {
        const prelude = segment.slice(0, repeatStart)
        if (!prelude.some(({ measure }) => measure.left === 'rptstart' || measure.right === 'rptend')) complement(prelude)
      } else {
        for (const boundary of [segment[repeatStart], value]) {
          if (boundary && partial(boundary)) invalidRepeatBoundary.add(boundary)
        }
      }
    }
  }
  const structurallyClosed = (value: typeof values[number]) => paired.has(value) && !invalidRepeatBoundary.has(value)
  // With an itinerary, the printed last section may be revisited earlier.
  // Check the actual performance endpoints, not their physical page order.
  const ordered = document.order ? orderedMeasureIndexes(measures, document.order) : playbackMeasureIndexes(measures)
  const timed = ordered.map(index => values[index]!).filter(value => !value.measure.interlude)
  const first = timed[0]
  const last = timed.at(-1)
  const endpointComplement = first && last && first !== last && partial(first) && partial(last)
    && equal(first.expected, last.expected) && equal(first.actual + last.actual, first.expected)
  // Split bars may join across a repeat entrance, return or exit. Check each
  // actual visit: a valid return must not hide an incompatible final exit.
  const joined = new Set<number>()
  for (let position = 0; position + 1 < ordered.length; position += 1) {
    const left = values[ordered[position]!]!, right = values[ordered[position + 1]!]!
    if (joined.has(position) || left.measure.interlude || right.measure.interlude) continue
    if (left.measure.right !== 'rptend' && right.measure.left !== 'rptstart') continue
    if (document.order && left.measure.sectionName !== right.measure.sectionName) continue
    const leftEvent = left.measure.events[0], rightEvent = right.measure.events[0]
    if ((leftEvent?.meterCount ?? document.meterCount) !== (rightEvent?.meterCount ?? document.meterCount)
      || (leftEvent?.meterUnit ?? document.meterUnit) !== (rightEvent?.meterUnit ?? document.meterUnit)) continue
    if (!partial(left) || !partial(right) || !equal(left.actual + right.actual, left.expected)) continue
    joined.add(position)
    joined.add(position + 1)
  }
  const routeClosed = new Set(timed.filter(partial))
  for (const [position, index] of ordered.entries()) {
    const value = values[index]!
    if (joined.has(position) || structurallyClosed(value)) continue
    if (endpointComplement && (position === 0 || position === ordered.length - 1)) continue
    routeClosed.delete(value)
  }
  const independentlyClosed = (value: typeof values[number]) => structurallyClosed(value) || routeClosed.has(value)
  const interior = new Set(timed.slice(1, -1))
  for (const value of values) {
    if (independentlyClosed(value)) continue
    if ((value === first || value === last) && !interior.has(value) && !invalidRepeatBoundary.has(value)) continue
    if (value.measure.multiRest || value.measure.interlude) continue
    if (!equal(value.actual, value.expected)) {
      report('M3N_METER_INCOMPLETE_MIDDLE', `第 ${value.index + 1} 小节：中间小节拍数不合规：期望 ${value.expected} 拍，实际 ${value.actual} 拍`, value.measure,
        { measure: value.index + 1, expected: value.expected, actual: value.actual })
    }
  }
  if (!first || !last) return diagnostics
  const firstActual = independentlyClosed(first) ? first.expected : first.actual
  const lastActual = independentlyClosed(last) ? last.expected : last.actual
  if (equal(firstActual, first.expected)) {
    if (!equal(lastActual, last.expected)) {
      report('M3N_METER_INCOMPLETE_FINAL', `第 ${last.index + 1} 小节：没有弱起时末小节拍数必须满拍：期望 ${last.expected} 拍，实际 ${last.actual} 拍`, last.measure,
        { measure: last.index + 1, expected: last.expected, actual: last.actual })
    }
  } else if (!equal(first.expected, last.expected) || !equal(firstActual + lastActual, first.expected)) {
    report('M3N_METER_PICKUP_MISMATCH', `首末小节拍数不互补：首 ${first.actual} 拍 + 末 ${last.actual} 拍，完整小节为 ${first.expected} 拍`, first.measure,
      { first: first.actual, last: last.actual, expected: first.expected })
  }
  return diagnostics
}

/** Absolute pitches with measure accidentals, key changes and octave shifts resolved. */
function resolveScorePitchContext(measures: readonly ScoreMeasure[]) {
  const upperNeighbors = new Map<ScoreEvent, string[]>()
  const resolved = new Map<ScoreEvent, string[]>()
  for (const measure of measures) {
    const accidentals = new Map<string, string>()
    let activeKey: string | undefined
    for (const event of measure.events) {
      if (activeKey !== event.key) {
        accidentals.clear()
        activeKey = event.key
      }
      // Graces precede their host: their written accidentals also apply to
      // following notes of the same pitch and octave within this measure.
      for (const mark of event.postfixes) {
        const grace = parseM3NGrace(mark)
        if (!grace) continue
        for (const pitch of parseM3NGroupPitches(grace.pitchSource) ?? []) {
          if (!parseM3NNote(pitch)?.accidentals) continue
          const value = m3nPitch(pitch, event.key)
          accidentals.set(`${value.pname}:${value.oct}`, value.accidGes ?? value.accid)
        }
      }
      resolved.set(event, event.pitches.map((pitch) => {
        const parsed = parseM3NNote(pitch)
        const value = m3nPitch(pitch, event.key)
        const accidentalKey = `${value.pname}:${value.oct}`
        if (parsed?.accidentals) accidentals.set(accidentalKey, value.accidGes ?? value.accid)
        const accidental = parsed?.accidentals
          ? value.accidGes ?? value.accid
          : accidentals.get(accidentalKey) ?? value.accidGes ?? value.accid
        return `${value.pname}:${value.oct + event.octaveShift}:${accidental}`
      }))
      upperNeighbors.set(event, event.pitches.map(pitch => {
        const parsed = parseM3NNote(pitch)
        if (!parsed || parsed.degreeRaw === '0') return ''
        const degree = Number(parsed.degreeRaw)
        const token = `${degree === 7 ? 1 : degree + 1}${parsed.octave}${degree === 7 ? 'e' : ''}`
        // Normalize octave suffixes when a low 7 crosses back into the base octave.
        const normalized = token.replace(/de$/, '')
        const value = m3nPitch(normalized, event.key)
        const accidental = accidentals.get(`${value.pname}:${value.oct}`) ?? value.accidGes ?? value.accid
        return `${value.pname}:${value.oct + event.octaveShift}:${accidental}`
      }))
    }
  }
  return { resolved, upperNeighbors }
}

function preparedPitchContext(measures: readonly ScoreMeasure[], semantics?: ScoreSemantics) {
  const saved = semantics?.pitches.get(measures)
  if (saved) return saved
  const result = resolveScorePitchContext(measures)
  semantics?.pitches.set(measures, result)
  return result
}
export function resolveScorePitches(measures: readonly ScoreMeasure[], semantics?: ScoreSemantics) {
  return preparedPitchContext(measures, semantics).resolved
}

/** Diatonic upper neighbors, including the active measure accidentals. */
export function resolveScoreTrillPitches(measures: readonly ScoreMeasure[], semantics?: ScoreSemantics) {
  return preparedPitchContext(measures, semantics).upperNeighbors
}

function validateTies(measures: readonly ScoreMeasure[], source?: string) {
  const diagnostics: ScoreDiagnostic[] = []
  const absolutePitches = resolveScorePitches(measures)
  const successors = scoreEventSuccessors(measures)
  // A silent house cannot be skipped while validating another house's target.
  const interrupted = new Set<ScoreEvent>()
  let preceding: ScoreEvent | undefined
  for (const index of playbackMeasureIndexes(measures)) {
    const measure = measures[index]!
    if (measure.interlude || measure.multiRest) {
      if (preceding?.tie) interrupted.add(preceding)
      preceding = undefined
    } else if (measure.events.length) preceding = measure.events.at(-1)
  }
  const events = measures.flatMap((measure, measureIndex) => measure.events.map((event) => ({ event, measureIndex })))
  for (const [index, item] of events.entries()) {
    const { event, measureIndex } = item
    for (const slot of event.tupletTies ?? []) {
      const pitches = absolutePitches.get(event) ?? []
      if (pitches[slot] && pitches[slot] === pitches[slot + 1] && event.pitches[slot + 1] !== '0') continue
      diagnostics.push(createScoreDiagnostic({ code: 'M3N_TIE_TARGET_MISMATCH', message: '连音组内延音目标的绝对音高不匹配', range: { start: event.sourceStart, end: event.sourceEnd } }))
    }
    if (!event.tie || event.kind === 'rest') continue
    const targets = successors.get(event) ?? []
    const sourceKind = event.kind === 'tuplet' ? 'note' : event.kind
    const sourcePitches = absolutePitches.get(event) ?? []
    const sourceTail = event.kind === 'tuplet' ? sourcePitches.slice(-1) : sourcePitches
    const crossesInterlude = measures.slice(measureIndex + 1, (events[index + 1]?.measureIndex ?? measureIndex) + 1).some(measure => measure.interlude)
    const matches = !interrupted.has(event) && !crossesInterlude && targets.length > 0 && targets.every(target => {
      const targetPitches = absolutePitches.get(target)
      return (
        (target.kind === sourceKind && targetPitches?.join(',') === sourceTail.join(','))
        // A tuplet is sequential: an incoming tie targets its first pitched
        // child, while an outgoing tie from a tuplet targets its final child.
        // Keep the event-level model, but compare against the child pitch here.
        || (sourceKind === 'note' && target.kind === 'tuplet' && targetPitches?.[0] === sourceTail[0])
      )
    })
    if (matches) continue
    const message = '延音目标的类型或绝对音高不匹配'
    const line = sourceLine(source, event.sourceStart)
    const measure = measureIndex + 1
    const located = line === undefined ? `第 ${measure} 小节：${message}` : `第 ${line} 行，第 ${measure} 小节：${message}`
    diagnostics.push(createScoreDiagnostic({
      code: 'M3N_TIE_TARGET_MISMATCH',
      message: located,
      range: { start: event.sourceStart, end: event.sourceEnd },
      messageArgs: { measure, ...(line === undefined ? {} : { line }) },
    }))
  }
  return diagnostics
}

const intervalLabels: Record<ScoreInterval['kind'], string> = {
  cresc: '渐强',
  decres: '渐弱',
  lg: '连音',
  accel: '渐快',
  rit: '渐慢',
  '8va': '高八度',
  '8vb': '低八度',
  inst: '乐器',
}

function validateIntervalSpans(document: ScoreDocument, source?: string) {
  const diagnostics: ScoreDiagnostic[] = []
  for (const interval of document.intervals) {
    if (interval.start === undefined || interval.endStart === undefined || interval.start !== interval.endStart) continue
    if (interval.kind === '8va' || interval.kind === '8vb' || interval.kind === 'inst'
      || interval.kind === 'cresc' || interval.kind === 'decres') continue
    // A tuplet contains several successive notes even when its source is one event.
    if (interval.kind === 'lg' && [...document.parts.values()].some(part => [...part.melody, ...part.bass]
      .some(measure => measure.events.some(event => event.sourceStart === interval.start && event.kind === 'tuplet' && event.pitches.length > 1)))) continue
    const message = `${intervalLabels[interval.kind]}区间只覆盖一个音符，无法渲染标记`
    const line = sourceLine(source, interval.start)
    diagnostics.push(createScoreDiagnostic({
      code: 'M3N_INTERVAL_SPAN',
      severity: 'warning',
      message: line === undefined ? message : `第 ${line} 行：${message}`,
      range: { start: interval.start, end: interval.end ?? interval.endStart },
    }))
  }
  return diagnostics
}

function validateCodaNavigation(document: ScoreDocument) {
  const diagnostics: ScoreDiagnostic[] = []
  for (const part of document.parts.values()) {
    const measures = writtenMeasures(part.melody)
    const marks = measures.map(measure => [...(measure.navigation ?? []), ...measure.events.flatMap(event => event.navigation)])
    const toCoda = marks.flatMap((values,index) => values.filter(mark => mark === 'tocoda').map(() => index))
    const coda = marks.flatMap((values,index) => values.filter(mark => mark === 'coda').map(() => index))
    if (!toCoda.length && !coda.length) continue
    const report = (message: string) => diagnostics.push(createScoreDiagnostic({
      code: 'M3N_SOURCE_REPEAT', message, range: measureRange(measures[toCoda[0] ?? coda[0]!]),
    }))
    if (toCoda.length !== 1 || coda.length !== 1) { report('To Coda 与 Coda 必须各有且仅有一个'); continue }
    const from = toCoda[0]!, to = coda[0]!
    if (document.order) report('Coda 导航不能与显式 order 混用')
    if (to <= from) report('Coda 必须位于 To Coda 之后')
    if (measures[from]!.ending || measures[to]!.ending) report('To Coda 与 Coda 必须放在房子之外的共同乐句')
    const itinerary = playbackMeasureIndexes(measures)
    const returnSource = marks.findIndex(values => values.includes('ds') || values.includes('dc'))
    if (returnSource >= to || (returnSource < 0 && !measures.some((measure,index) => index >= from && index < to && measure.right === 'rptend'))) report('Coda 必须位于反复终点或 D.S./D.C. 之后')
    const jump = itinerary.findIndex((index,position) => index === from && itinerary[position + 1] === to
      && (returnSource < 0 ? position > itinerary.indexOf(from) : itinerary.slice(0,position).includes(returnSource)))
    if (jump < 0) report('To Coda 必须能在反复或 D.S./D.C. 返回后跳至 Coda')
  }
  return diagnostics
}

export function validateScoreDocument(document: ScoreDocument, options: { skipBeatValidation?: boolean; source?: string } = {}): ScoreDiagnostic[] {
  const diagnostics: ScoreDiagnostic[] = []
  diagnostics.push(...validateIntervalSpans(document, options.source), ...validateCodaNavigation(document))
  for (const part of document.parts.values()) {
    const melody = writtenMeasures(part.melody)
    const bass = writtenMeasures(part.bass)
    const passes = measurePlaybackPasses(melody)
    for (const measure of melody) {
      const keyed = measure.events.find(event => event.keyPasses) ?? (measure.multiRestState?.keyPasses ? measure.multiRestState : undefined)
      if (!keyed?.keyPasses) continue
      const required = Math.max(...(passes.get(measure) ?? [1]))
      if (document.order || keyed.keyPasses.length < required) diagnostics.push(createScoreDiagnostic({
        code: 'M3N_SOURCE_KEY',
        message: document.order ? '分遍调号不能与显式 order 混用' : `分遍调号缺少第 ${required} 遍的调性`,
        range: measureRange(measure),
      }))
    }
    if (!options.skipBeatValidation) diagnostics.push(...validateMeasureDurations(document, melody, options.source))
    diagnostics.push(...validateTies(melody, options.source), ...validateTies(bass, options.source))
    if (bass.length === 0) continue
    if (melody.length !== bass.length) {
      const message = `双谱表小节数量不一致：正文 ${melody.length} 小节，低音 ${bass.length} 小节`
      diagnostics.push(createScoreDiagnostic({
        code: 'M3N_BASS_MEASURE_COUNT',
        message,
        range: measureRange(bass.at(-1)),
        messageArgs: { melodyMeasures: melody.length, bassMeasures: bass.length },
      }))
      continue
    }
    for (const [index, melodyMeasure] of melody.entries()) {
      const bassMeasure = bass[index]
      if (!bassMeasure) continue
      const melodyBeats = measureBeats(melodyMeasure)
      const bassBeats = measureBeats(bassMeasure)
      if (melodyMeasure.interlude && bassMeasure.events.length) {
        diagnostics.push(createScoreDiagnostic({ code: 'M3N_BASS_DURATION_MISMATCH', message: '不定长间奏位置的低音必须为空', range: measureRange(bassMeasure) }))
      }
      if (Math.abs(melodyBeats - bassBeats) <= EPSILON) continue
      const message = `双谱表第 ${index + 1} 小节时值不一致：正文 ${melodyBeats} 拍，低音 ${bassBeats} 拍`
      diagnostics.push(createScoreDiagnostic({
        code: 'M3N_BASS_DURATION_MISMATCH',
        message,
        range: measureRange(bassMeasure),
        messageArgs: { measure: index + 1, melodyBeats, bassBeats },
      }))
    }
  }
  return diagnostics
}
