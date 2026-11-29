import type { ScoreInterval } from '@m3n/notation'
import type { StaffEvent } from './staff-document.js'
import { findStaffDuration } from './staff-duration.js'

const epsilon = 1e-7
const aligned = (value: number, unit: number) => Math.abs(value / unit - Math.round(value / unit)) < epsilon

/** Preserve readable beats, the simple-meter midpoint and compound beat groups. */
function readableDuration(onset: number, beats: number, count: number, unit: number) {
  const written = findStaffDuration(beats)
  if (!written) return false
  const beat = 4 / unit, capacity = count * beat, end = onset + beats
  if (end > capacity + epsilon) return false
  if (count > 3 && count % 3 === 0) {
    const group = beat * 3
    if (Math.floor((onset + epsilon) / group) !== Math.floor((end - epsilon) / group)) return false
  } else if (count % 2 === 0 && onset > epsilon && onset < capacity / 2 - epsilon && end > capacity / 2 + epsilon) return false
  // An offbeat quarter must not hide the next beat, nor an offbeat eighth
  // hide the next half beat. Dots retain the alignment of their base value.
  return aligned(onset, Math.min(4 / written.dur, beat))
}

/** Display-only reduction: original events remain available for playback/source IDs. */
export function mergeStaffTiedNotes(items: StaffEvent[], intervals: readonly ScoreInterval[], staff: 'melody' | 'bass', beatOffset: number, count: number, unit: number): StaffEvent[] {
  const boundaries = new Set(intervals.filter(interval => interval.staff === staff)
    .flatMap(interval => [interval.start, interval.endStart]))
  const endings = new Set(intervals.filter(interval => interval.staff === staff).map(interval => interval.endStart))
  const result: StaffEvent[] = []
  for (let index = 0; index < items.length;) {
    const first = items[index]!, event = first.event
    let end = index, best = index, beats = first.beats, bestBeats = beats
    if ((event.kind === 'note' || event.kind === 'chord') && !event.postfixes.length && !endings.has(event.sourceStart)) {
      while (items[end]!.event.tie && end + 1 < items.length) {
        const next = items[end + 1]!, other = next.event
        if (other.kind !== event.kind || other.key !== event.key || next.key !== first.key
          || other.octaveShift !== event.octaveShift || other.meterCount !== event.meterCount || other.meterUnit !== event.meterUnit
          || other.tempo !== event.tempo || other.dynamic !== event.dynamic
          || first.pitches.map(p => p.key).sort().join(' ') !== next.pitches.map(p => p.key).sort().join(' ')
          || other.postfixes.length || other.prefix || next.chord || other.text || other.expression || other.sectionLabel
          || other.navigation.length || next.lyrics.some(lyric => lyric.kind !== 'placeholder') || boundaries.has(other.sourceStart)) break
        end++
        beats += next.beats
        if (readableDuration(first.onset + beatOffset, beats, event.meterCount ?? count, event.meterUnit ?? unit)) {
          best = end; bestBeats = beats
        }
      }
    }
    if (best === index) result.push(first)
    else {
      const sources = items.slice(index, best + 1), last = sources.at(-1)!
      result.push({ ...first, beats: bestBeats, sources,
        event: { ...event, beats: bestBeats, tie: last.event.tie, sourceEnd: last.event.sourceEnd } })
    }
    index = best + 1
  }
  return result
}
