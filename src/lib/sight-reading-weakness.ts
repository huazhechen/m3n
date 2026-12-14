import type { PracticeHistory } from './sight-reading-history'
import type { SightReadingSettings } from './sight-reading'

/** Recent same-key attempts estimate pitch and interval errors independently. */
export function sightReadingWeakness(history: PracticeHistory, settings: SightReadingSettings) {
  const pitch = new Map<number, { total: number; errors: number }>()
  const interval = new Map<number, { total: number; errors: number }>()
  const add = (map: Map<number, { total: number; errors: number }>, key: number, error: boolean) => {
    const value = map.get(key) ?? { total: 0, errors: 0 }
    value.total++; value.errors += Number(error); map.set(key, value)
  }
  for (const row of history.rows.slice(-500)) {
    if (row.preferences.settings.key !== settings.key || row.preferences.settings.lastHole !== settings.lastHole) continue
    for (const note of row.notes) {
      if (note.interrupted || (!note.attempts && !note.missed)) continue
      const step = note.target.movableOctave * 7 + note.target.degree - 1
      add(pitch, step, !note.first)
      if (note.previous) add(interval, step - (note.previous.movableOctave * 7 + note.previous.degree - 1), !note.first)
    }
  }
  // A small prior and a cap prevent sparse failures from dominating the melody.
  const factor = (sample?: { total: number; errors: number }) => sample ? 1 + Math.min(1, sample.errors / (sample.total + 4) * 2) : 1
  return (from: number, to: number) => Math.min(2, factor(pitch.get(to)) * factor(interval.get(to - from)))
}
