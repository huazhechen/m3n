import { assertScoreSemantics, prepareScoreSemantics, type ScoreSemantics } from './notation/score-semantics.js'
import { beatBoundary } from './notation/beat-fraction.js'
import { unfoldScorePerformance } from './notation/performance-order.js'
import { parseM3NGrace, parseM3NGroupPitches } from './notation/m3n-groups.js'
import { resolveScorePitches, resolveScoreTrillPitches } from './notation/score-rules.js'
import { scoreEventIds } from './score-event-ids.js'
import { m3nPitch } from './m3n-direct.js'
import type { ScoreDocument, ScoreEvent } from './notation/score-document.js'
import { preparePerformanceDynamics, performanceVelocity } from './performance-dynamics.js'
import { scoreEventSuccessors } from './notation/ending-connections.js'
import { tempoForExpression } from './notation/tempo.js'

/** Positions and durations are quarter-note beats, independent of audio devices. */
export type PerformanceNote = { start: number; end: number; pitch: number; channel: number; velocity: number }
export type PerformanceElement = { start: number; end: number; xmlId: string; rendition: number; voice: string; tupletSlot?: number; orderIndex?: number }
export type PerformanceTempo = { beat: number; qpm: number }
export type PerformanceMeter = { beat: number; count: number; unit: number }
export type ScorePerformance = {
  notes: PerformanceNote[]
  elements: PerformanceElement[]
  tempos: PerformanceTempo[]
  meters: PerformanceMeter[]
  beats: number
}

const natural: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const alterations: Record<string, number> = { s: 1, ss: 2, x: 2, f: -1, ff: -2, n: 0, '': 0 }

function midiPitch(value: string) {
  const [letter, octave, accidental = ''] = value.split(':')
  const pitch = 12 * (Number(octave) + 1) + (natural[letter!] ?? NaN) + (alterations[accidental] ?? NaN)
  if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) throw new Error(`音高超出 MIDI 范围：${value}`)
  return pitch
}

function gracePitch(token: string, event: ScoreEvent) {
  const value = m3nPitch(token, event.key)
  return midiPitch(`${value.pname}:${value.oct + event.octaveShift}:${value.accidGes ?? value.accid}`)
}

/** Compile the domain's itinerary once. No XML, third-party music engine or DOM. */
export function compileScorePerformance(document: ScoreDocument, semantics?: ScoreSemantics): ScorePerformance {
  semantics ??= prepareScoreSemantics(document)
  assertScoreSemantics(document, semantics)
  if (semantics?.performance) return semantics.performance
  if (!Number.isFinite(document.tempo) || document.tempo <= 0) throw new Error('播放速度必须为正数。')
  const unfolded = unfoldScorePerformance(document, semantics)
  const ids = scoreEventIds(unfolded, semantics?.unfolded)
  const writtenIds = scoreEventIds(document, semantics)
  const dynamics = preparePerformanceDynamics(document)
  const dynamicsById = new Map([...writtenIds].map(([event, id]) => [id, dynamics.get(event)]))
  const tieTargets = new Map<string, Set<string>>()
  for (const part of document.parts.values()) for (const staff of ['melody', 'bass'] as const) {
    for (const [event, targets] of scoreEventSuccessors(part[staff]))
      tieTargets.set(writtenIds.get(event)!, new Set(targets.map(target => writtenIds.get(target)!)))
  }
  const hasTempoDirective = document.hasTempoDirective ?? document.hasExplicitTempo
  let expressionTempo = document.tempo
  const result: ScorePerformance = {
    notes: [], elements: [], tempos: [{ beat: 0, qpm: document.tempo }],
    meters: [{ beat: 0, count: document.meterCount, unit: document.meterUnit }], beats: 0,
  }
  const meterFor = (settings: Pick<ScoreEvent, 'meterCount' | 'meterUnit'>) => {
    const count = settings.meterCount ?? document.meterCount, unit = settings.meterUnit ?? document.meterUnit
    if (!Number.isInteger(count) || count <= 0 || !Number.isInteger(Math.log2(unit))) throw new Error('播放拍号无效。')
    return { count, unit }
  }
  const applySettings = (settings: Pick<ScoreEvent, 'tempo' | 'meterCount' | 'meterUnit' | 'expression'>, beat: number) => {
    if (!hasTempoDirective && settings.expression) expressionTempo = tempoForExpression(settings.expression) ?? expressionTempo
    const tempo = hasTempoDirective ? settings.tempo ?? document.tempo : expressionTempo
    if (!Number.isFinite(tempo) || tempo <= 0) throw new Error('播放速度必须为正数。')
    const meter = meterFor(settings)
    if (result.tempos.at(-1)!.qpm !== tempo) {
      if (beat === 0 && result.tempos.length === 1) result.tempos[0] = { beat, qpm: tempo }
      else result.tempos.push({ beat, qpm: tempo })
    }
    if (result.meters.at(-1)!.count !== meter.count || result.meters.at(-1)!.unit !== meter.unit) result.meters.push({ beat, ...meter })
  }
  type Ornament = { kind: 'tr' | 'prall'; start: number; upper: number; velocityAt: (beat: number) => number }
  const ornaments = new Map<PerformanceNote, Ornament[]>()
  let partStart = 0
  let firstMeasure = true
  for (const [partName, part] of unfolded.parts) {
    const pitches = { melody: resolveScorePitches(part.melody, semantics?.unfolded), bass: resolveScorePitches(part.bass, semantics?.unfolded) }
    const upperPitches = { melody: resolveScoreTrillPitches(part.melody, semantics?.unfolded), bass: resolveScoreTrillPitches(part.bass, semantics?.unfolded) }
    const pendingTies = { melody: new Map<number, { note: PerformanceNote; target: Set<string> | undefined }>(), bass: new Map<number, { note: PerformanceNote; target: Set<string> | undefined }>() }
    let measureStart = partStart
    for (let index = 0; index < Math.max(part.melody.length, part.bass.length); index++) {
      let measureEnd = measureStart
      for (const staff of ['melody', 'bass'] as const) {
        const measure = part[staff][index]
        if (!measure) continue
        let cursor = measureStart
        if (measure.interlude || part.melody[index]?.interlude) {
          if (staff === 'melody' && measure.multiRestState) applySettings(measure.multiRestState, cursor)
          pendingTies[staff].clear()
          continue
        }
        if (measure.multiRest) {
          if (staff === 'melody' && measure.multiRestState) applySettings(measure.multiRestState, cursor)
          const meter = measure.multiRestState ? meterFor(measure.multiRestState) : result.meters.at(-1)!
          cursor += measure.multiRest * meter.count * 4 / meter.unit
          pendingTies[staff].clear()
        }
        for (const event of measure.events) {
          if (!Number.isFinite(event.beats) || event.beats <= 0) throw new Error('播放音符时值必须为正数。')
          if (staff === 'melody') applySettings(event, cursor)
          const id = ids.get(event)!
          const rendition = Number(/-rend(\d+)$/.exec(id)?.[1] ?? 1)
          const xmlId = id.replace(/-rend\d+$/, '')
          const eventStart = cursor
          const velocityAt = (beat: number) => performanceVelocity(dynamicsById.get(xmlId), beat - eventStart)
          const slots = event.kind === 'tuplet' ? event.pitches.length : 1
          const boundaries = Array.from({ length: slots + 1 }, (_, slot) => beatBoundary(cursor, event.beats, slot, slots))
          for (let slot = 0; slot < slots; slot++) {
            result.elements.push({ start: boundaries[slot]!, end: boundaries[slot + 1]!,
              xmlId, rendition, voice: `${partName}:${staff}`,
              ...(event.kind === 'tuplet' ? { tupletSlot: slot } : {}),
              ...(measure.orderIndex === undefined ? {} : { orderIndex: measure.orderIndex }) })
          }
          const resolved = pitches[staff].get(event) ?? []
          const channel = staff === 'melody' ? 0 : 1
          const previous = pendingTies[staff]
          const next = new Map<number, { note: PerformanceNote; target: Set<string> | undefined }>()
          let previousTupletNote: PerformanceNote | undefined
          const addNote = (token: string, slot: number, start: number, end: number, outgoing: boolean) => {
            if (token === '0') return
            const pitch = midiPitch(resolved[slot]!)
            const markOrnament = (note: PerformanceNote) => {
              const kind = event.postfixes.includes('tr') ? 'tr' : event.postfixes.includes('prall') ? 'prall' : undefined
              if (!kind) return
              const marks = ornaments.get(note) ?? []
              // Repeated trill marks continue the current trill; each prall is a new turn.
              if (kind === 'tr' && marks.at(-1)?.kind === 'tr') return
              marks.push({ kind, start, upper: midiPitch(upperPitches[staff].get(event)![slot]!), velocityAt })
              ornaments.set(note, marks)
            }
            const tied = previous.get(pitch)
            const internal = event.kind === 'tuplet' && event.tupletTies?.includes(slot - 1) ? previousTupletNote : undefined
            if (internal && internal.pitch === pitch && Math.abs(internal.end - start) < 1e-7) {
              internal.end = end
              if (outgoing) next.set(pitch, { note: internal, target: tieTargets.get(xmlId) })
              return
            }
            if (tied && tied.target?.has(xmlId) && Math.abs(tied.note.end - cursor) < 1e-7 && (event.kind !== 'tuplet' || slot === 0)) tied.note.end = end
            else {
              const note = { start, end, pitch, channel, velocity: velocityAt(start) }
              result.notes.push(note)
              previousTupletNote = note
              markOrnament(note)
              if (outgoing) next.set(pitch, { note, target: tieTargets.get(xmlId) })
              return
            }
            previousTupletNote = tied.note
            markOrnament(tied.note)
            if (outgoing) next.set(pitch, { note: tied.note, target: tieTargets.get(xmlId) })
          }
          // GM side stick represents an unpitched attack, independent of key/transpose.
          if (event.unpitched) result.notes.push({ start: cursor, end: cursor + event.beats, pitch: 37, channel: 9, velocity: 64 })
          if (event.kind !== 'rest' && !event.unpitched) {
            // Preserve the old renderer's on-beat grace convention: short
            // acciaccaturas steal 1/16 quarter beat, appoggiaturas half the host.
            const graces = event.postfixes.flatMap(mark => {
              const grace = parseM3NGrace(mark)
              return grace ? [{ ...grace, pitches: (parseM3NGroupPitches(grace.pitchSource) ?? []).filter(pitch => pitch !== '0') }] : []
            })
            const hostBeats = event.kind === 'tuplet' ? event.beats / event.pitches.length : event.beats
            const requested = graces.map(grace => grace.kind === 'ap' ? hostBeats / 2 : grace.pitches.length / 16)
            const total = requested.reduce((sum, value) => sum + value, 0)
            const scale = total > hostBeats / 2 ? hostBeats / (2 * total) : 1
            let onset = cursor
            graces.forEach((grace, group) => {
              const duration = requested[group]! * scale / Math.max(1, grace.pitches.length)
              for (const token of grace.pitches) {
                result.notes.push({ start: onset, end: onset + duration, pitch: gracePitch(token, event), channel, velocity: velocityAt(onset) })
                onset += duration
              }
            })
            if (event.kind === 'tuplet') {
              event.pitches.forEach((token, slot) => addNote(token, slot, slot === 0 ? onset : boundaries[slot]!, boundaries[slot + 1]!, event.tie && slot === (event.tieFromTupletIndex ?? event.pitches.length - 1)))
            } else event.pitches.forEach((token, slot) => {
              const spread = event.postfixes.includes('arp') ? Math.min(slot / 16, (cursor + event.beats - onset) / 2) : 0
              addNote(token, slot, onset + spread, cursor + event.beats, event.tie)
            })
          }
          pendingTies[staff] = next
          cursor = slots ? boundaries[slots]! : cursor + event.beats
        }
        measureEnd = Math.max(measureEnd, cursor)
      }
      if (firstMeasure) {
        const openingMeter = result.meters[0]!
        const fullMeasureBeats = openingMeter.count * 4 / openingMeter.unit
        const openingMeasureBeats = measureEnd - measureStart
        if (openingMeasureBeats < fullMeasureBeats - 1e-7) {
          result.meters[0] = { ...openingMeter, beat: openingMeasureBeats }
        }
        firstMeasure = false
      }
      measureStart = measureEnd
    }
    partStart = measureStart
  }
  // Expand after tie merging so ornaments retain the full tied sustain.
  result.notes = result.notes.flatMap(note => {
    const marks = ornaments.get(note)
    if (!marks) return [note]
    const notes: PerformanceNote[] = note.start < marks[0]!.start ? [{ ...note, end: marks[0]!.start }] : []
    marks.forEach((mark, slot) => {
      const end = marks[slot + 1]?.start ?? note.end
      const duration = end - mark.start
      // A prall makes one quick upper turn, then sustains the principal.
      // Short hosts divide into thirds; longer hosts use two 32nd-note attacks.
      const count = mark.kind === 'prall' ? 3 : Math.max(3, Math.round(duration * 8) | 1)
      const step = mark.kind === 'prall' ? Math.min(1 / 8, duration / 3) : duration / count
      for (let index = 0; index < count; index++) {
        notes.push({ ...note, pitch: index % 2 ? mark.upper : note.pitch, velocity: mark.velocityAt(mark.start + step * index),
          start: mark.start + step * index,
          end: index === count - 1 ? end : mark.start + step * (index + 1) })
      }
    })
    return notes
  })
  result.beats = partStart
  result.notes.sort((a, b) => a.start - b.start || a.channel - b.channel || a.pitch - b.pitch)
  result.elements.sort((a, b) => a.start - b.start)
  if (semantics) semantics.performance = result
  return result
}
