import type { ScoreDocument, ScoreEvent } from './notation/score-document.js'

/** A moderately strong default leaves headroom for explicit forte markings. */
export const DEFAULT_PLAYBACK_VELOCITY = 96
export const DYNAMIC_VELOCITIES: Readonly<Record<string, number>> = {
  ppp: 36, pp: 48, p: 60, mp: 74, mf: 88, f: 102, ff: 114, fff: 124,
}
type Ramp = { from: number; target: number; start: number; end: number; finish: number }
export type PerformanceDynamic = { velocity: number; target: number; duration: number; accent: number }
const clamp = (value: number) => Math.max(1, Math.min(127, Math.round(value)))
const rampAt = (ramp: Ramp, beat: number) => ramp.from + (ramp.target - ramp.from) * Math.max(0, Math.min(1, (beat - ramp.start) / Math.max(Number.EPSILON, ramp.finish - ramp.start)))

/** Written expression repeats with its written events, independent of itinerary. */
export function preparePerformanceDynamics(document: ScoreDocument): Map<ScoreEvent, PerformanceDynamic> {
  const result = new Map<ScoreEvent, PerformanceDynamic>()
  for (const part of document.parts.values()) for (const staff of ['melody', 'bass'] as const) {
    let beat = 0
    const records = part[staff].flatMap(measure => {
      if (measure.multiRest) beat += measure.multiRest * (measure.multiRestState?.meterCount ?? document.meterCount) * 4 / (measure.multiRestState?.meterUnit ?? document.meterUnit)
      return measure.events.map(event => {
        const start = beat
        beat += event.beats
        return { event, start, end: beat }
      })
    })
    const indexes = new Map(records.map((record, index) => [record.event.sourceStart, index]))
    const starts = new Map<number, Array<{ last: number; rising: boolean }>>()
    for (const interval of document.intervals) {
      if (interval.staff !== staff || (interval.kind !== 'cresc' && interval.kind !== 'decres')) continue
      const first = indexes.get(interval.start ?? -1), last = indexes.get(interval.endStart ?? -1)
      if (first === undefined || last === undefined || last < first) continue
      const group = starts.get(first) ?? []
      group.push({ last, rising: interval.kind === 'cresc' })
      starts.set(first, group)
    }
    let current = DEFAULT_PLAYBACK_VELOCITY
    let active: Ramp[] = []
    for (const [index, record] of records.entries()) {
      const ended = active.filter(ramp => ramp.end <= record.start).sort((a, b) => a.end - b.end || a.start - b.start)
      if (ended.length) current = ended.at(-1)!.target
      active = active.filter(ramp => ramp.end > record.start)
      const explicit = DYNAMIC_VELOCITIES[record.event.dynamic ?? '']
      if (explicit !== undefined) {
        current = explicit
        // A new printed level takes effect immediately, including inside a ramp.
        active.forEach(ramp => { ramp.from = explicit; ramp.start = record.start })
      }
      for (const interval of starts.get(index) ?? []) {
        const from = active.length ? rampAt(active.at(-1)!, record.start) : current
        const targetMark = records.slice(index + 1, interval.last + 2).find(next => DYNAMIC_VELOCITIES[next.event.dynamic ?? ''] !== undefined)
        const marked = targetMark && DYNAMIC_VELOCITIES[targetMark.event.dynamic!]!
        const target = marked !== undefined && (interval.rising ? marked > from : marked < from)
          ? marked : clamp(from + (interval.rising ? 16 : -16))
        active.push({ from, target, start: record.start, end: records[interval.last]!.end,
          finish: marked === target ? targetMark!.start : records[interval.last]!.end })
      }
      const ramp = active.at(-1)
      const velocity = ramp ? rampAt(ramp, record.start) : current
      result.set(record.event, { velocity, target: ramp?.target ?? velocity,
        duration: Math.max(0, (ramp?.finish ?? record.start) - record.start),
        accent: record.event.prefix === 'sfz' ? 18 : record.event.postfixes.includes('str') ? 12 : 0 })
    }
  }
  return result
}

export function performanceVelocity(plan: PerformanceDynamic | undefined, offset = 0): number {
  if (!plan) return DEFAULT_PLAYBACK_VELOCITY
  const fraction = plan.duration > 0 ? Math.max(0, Math.min(1, offset / plan.duration)) : 0
  return clamp(plan.velocity + (plan.target - plan.velocity) * fraction + plan.accent)
}
