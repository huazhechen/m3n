import { describe, expect, it } from 'vitest'
import { emptyHistory, type PracticeRow } from './sight-reading-history'
import { DEFAULT_SIGHT_READING_SETTINGS } from './sight-reading'
import { sightReadingWeakness } from './sight-reading-weakness'

const answer = (degree: number) => ({ degree, midi: 60 + degree, name: 'C', octave: 4, movableOctave: 0 })
function row(key = 'C'): PracticeRow {
  return { id: 'a:0', session: 'a', row: 0, createdAt: 0, endedAt: 1, complete: true, continuous: false,
    preferences: { settings: { ...DEFAULT_SIGHT_READING_SETTINGS, key: key as 'C' }, labelMode: 'degree', degreeColors: false, soundEnabled: true, microphone: false, continuous: false },
    notes: Array.from({ length: 12 }, () => ({ target: answer(3), previous: answer(1), rhythms: [], input: 'button' as const, attempts: 1, first: false, correct: true, missed: false, interrupted: false })) }
}
describe('sight reading weakness', () => {
  it('uses bounded recent failures for pitches and intervals in the same key and range', () => {
    const history = emptyHistory()
    history.rows.push(row())
    const weight = sightReadingWeakness(history, DEFAULT_SIGHT_READING_SETTINGS)
    expect(weight(0, 2)).toBeGreaterThan(weight(0, 1))
    expect(weight(0, 2)).toBeLessThanOrEqual(2)
    expect(weight(1, 2)).toBeGreaterThan(1)
    expect(sightReadingWeakness(history, { ...DEFAULT_SIGHT_READING_SETTINGS, key: 'G' })(0, 2)).toBe(1)
  })
  it('ignores interrupted notes and leaves new histories unbiased', () => {
    const history = emptyHistory(), sample = row()
    sample.notes.forEach(note => { note.interrupted = true })
    history.rows.push(sample)
    expect(sightReadingWeakness(history, DEFAULT_SIGHT_READING_SETTINGS)(0, 2)).toBe(1)
  })
})
