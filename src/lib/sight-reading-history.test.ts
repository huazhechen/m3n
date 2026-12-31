import { describe, expect, it } from 'vitest'
import {
  EMPTY_FILTER, HISTORY_LIMITS, SightReadingRecorder, describePracticeNotes, emptyHistory, historyCurve, historyTotals,
  clearIncompatiblePracticeArchive, insertPracticeRow, practiceSpeed, practiceConfigurationKey, totalNotes, type PracticeRow,
} from './sight-reading-history'
import { DEFAULT_SIGHT_READING_SETTINGS, generateSightReadingRound, startTimedSightReading } from './sight-reading'
import { parsePracticeBackup } from './sight-reading-history-storage'
import type { SightReadingPreferences } from './sight-reading-preferences'

const preferences: SightReadingPreferences = {
  settings: DEFAULT_SIGHT_READING_SETTINGS, labelMode: 'degree', degreeColors: false, soundEnabled: false, microphone: false, continuous: true,
}
const a = { degree: 1, midi: 60, name: 'C', octave: 4, movableOctave: 0 }
const b = { degree: 2, midi: 62, name: 'D', octave: 4, movableOctave: 0 }
const details = [{ start: 0, end: 1, rhythms: ['quarter'] }, { start: 1, end: 2, rhythms: ['quarter'] }]
function row(index: number, notes = 1): PracticeRow {
  return { id: `session:${index}`, session: 'session', row: index, createdAt: 1, endedAt: index + 10,
    complete: true, continuous: true, preferences,
    notes: Array.from({ length: notes }, () => ({ target: a, rhythms: ['quarter'], input: 'keyboard', attempts: 1, first: true, correct: true, missed: false, interrupted: false, responseMs: 250 })) }
}
describe('sight-reading practice history', () => {
  it('saves logical rows immediately, counts retries once and replaces partial checkpoints', () => {
    const saved: PracticeRow[] = []
    const recorder = new SightReadingRecorder(preferences, value => saved.push(value))
    recorder.append([a, b], details, [1, 2])
    recorder.start(100)
    recorder.setInput('keyboard')
    recorder.attempt(0, 62, 120)
    recorder.flush()
    expect(saved[0]!.notes[0]).toMatchObject({ attempts: 1, interrupted: true, first: false })
    recorder.attempt(0, 60, 200)
    recorder.complete(0, 200)
    expect(saved[1]!.id).toBe(saved[0]!.id)
    expect(saved[1]!.complete).toBe(true)
    expect(saved[1]!.notes[0]).toMatchObject({ attempts: 2, first: false, correct: true, responseMs: 100, input: 'keyboard' })
    recorder.attempt(1, 62, 240)
    recorder.complete(1, 240)
    recorder.complete(1, 240)
    recorder.flush()
    expect(saved).toHaveLength(3)
    expect(saved[2]!.notes[0]!.previous).toEqual(a)
    const history = emptyHistory()
    for (const value of saved) insertPracticeRow(history, value)
    expect(historyTotals(history, EMPTY_FILTER).all).toMatchObject({ notes: 2, first: 1, correct: 2, attempts: 3 })
  })
  it('captures every timed miss and early acceptance before details can be discarded', () => {
    const saved: PracticeRow[] = []
    const recorder = new SightReadingRecorder({ ...preferences, settings: { ...preferences.settings, tempo: 60 } }, value => saved.push(value))
    recorder.append([a, b, a], [...details, { start: 2, end: 3, rhythms: ['quarter'] }], [1, 2, 3])
    recorder.start(0)
    const notes = [60, 62, 60].map((pitch, index) => ({ pitch, start: index, end: index + 1, velocity: 96, channel: 0 }))
    const clock = startTimedSightReading(notes, 60, 0, true, false, recorder.timed)
    clock.answer(64, 30)
    clock.answer(60, 50)
    clock.answer(62, 800)
    clock.advance(3100)
    expect(saved).toHaveLength(3)
    expect(saved[0]!.notes[0]).toMatchObject({ first: false, correct: true, attempts: 2, onsetMs: 30 })
    expect(saved[1]!.notes[0]).toMatchObject({ first: true, correct: true, onsetMs: -200 })
    expect(saved[2]!.notes[0]).toMatchObject({ attempts: 0, missed: true })
    expect(recorder.practiced).toBe(3)
    expect(practiceSpeed(totalNotes(saved.flatMap(row => row.notes)))).toBe(60)
  })
  it('bounds row and note detail, retaining lifetime dimensions and cumulative curve', () => {
    const history = emptyHistory()
    // Fill in one operation to keep this retention regression small and fast.
    history.rows = Array.from({ length: HISTORY_LIMITS.rows }, (_, index) => row(index))
    insertPracticeRow(history, row(HISTORY_LIMITS.rows))
    expect(history.rows).toHaveLength(HISTORY_LIMITS.rows)
    expect(history.archivedNotes).toBe(1)
    insertPracticeRow(history, row(0))
    expect(historyTotals(history, EMPTY_FILTER).all!.notes).toBe(HISTORY_LIMITS.rows + 1)
    expect(historyTotals(history, { ...EMPTY_FILTER, input: 'harmonica' }).all).toBeUndefined()
    expect(historyTotals(history, EMPTY_FILTER, 'degree')['1']!.notes).toBe(HISTORY_LIMITS.rows + 1)
    expect(historyCurve(history).at(-1)!.to).toBe(HISTORY_LIMITS.rows + 1)
    expect(parsePracticeBackup(JSON.stringify(history))).toEqual(history)
    const large = emptyHistory()
    large.rows = [row(0, 30_000), row(1, 20_000)]
    insertPracticeRow(large, row(2))
    expect(large.rows.reduce((sum, item) => sum + item.notes.length, 0)).toBeLessThanOrEqual(HISTORY_LIMITS.notes)
    expect(historyTotals(large, EMPTY_FILTER).all!.notes).toBe(50_001)
  })
  it('keeps curve points bounded and uses practiced rows on the horizontal axis', () => {
    const history = emptyHistory()
    history.rows = Array.from({ length: 260 }, (_, index) => row(index, 500))
    const curve = historyCurve(history)
    expect(curve).toHaveLength(HISTORY_LIMITS.points)
    expect(curve[0]!.from).toBe(0)
    expect(curve.at(-1)!.to).toBe(260)
    expect(curve.reduce((sum, point) => sum + point.totals.notes, 0)).toBe(130_000)
    expect(historyCurve(history, { ...EMPTY_FILTER, input: 'keyboard' }, true).at(-1)!.to).toBe(260)
  })
  it('groups long ear trends without losing questions or averaging percentages', () => {
    const history = emptyHistory()
    history.rows = Array.from({ length: 41 }, (_, i) => {
      const item = row(i)
      item.notes[0]!.first = i % 3 !== 0
      item.notes[0]!.durationMs = 500 + i
      return item
    })
    const points = historyCurve(history, EMPTY_FILTER, true, 16)
    expect(points).toHaveLength(16)
    for (const point of points) {
      const notes = history.rows.slice(point.from, point.to).flatMap(item => item.notes)
      expect(point.totals).toMatchObject({ notes: notes.length, first: notes.filter(note => note.first).length,
        durationMs: notes.reduce((sum, note) => sum + note.durationMs!, 0) })
    }
    expect(historyCurve(history)).toHaveLength(41)
  })
  it('groups only key, range and rhythm, ignoring presentation and input settings', () => {
    const base: SightReadingPreferences = { ...preferences, settings: { ...preferences.settings, rhythms: ['eighth', 'dotted'] } }
    const changes: SightReadingPreferences[] = [
      { ...base, settings: { ...base.settings, key: 'G' } },
      { ...base, settings: { ...base.settings, lastHole: 5 } },
      { ...base, settings: { ...base.settings, rhythms: [] } },
      { ...base, settings: { ...base.settings, tempo: 60 } },
      { ...base, labelMode: 'movable-solfege' },
      { ...base, soundEnabled: true },
      { ...base, degreeColors: true },
      { ...base, microphone: true },
      { ...base, continuous: false },
    ]
    const history = emptyHistory()
    history.rows = [base, ...changes].map((p, index) => ({ ...row(index), preferences: p }))
    const configuration = practiceConfigurationKey(base)
    const filter = { ...EMPTY_FILTER, configuration }
    expect(historyTotals(history, EMPTY_FILTER).all!.notes).toBe(10)
    expect(historyTotals(history, filter).all!.notes).toBe(7)
    expect(historyCurve(history, filter, true)).toHaveLength(7)
    expect(historyCurve(history, filter, true).at(-1)!.to).toBe(7)
    expect(practiceConfigurationKey({ ...base, settings: { ...base.settings, rhythms: ['dotted', 'eighth'] } })).toBe(configuration)
    for (const p of changes.slice(0, 3)) expect(practiceConfigurationKey(p)).not.toBe(configuration)
    for (const p of changes.slice(3)) expect(practiceConfigurationKey(p)).toBe(configuration)
  })
  it('preserves exact configuration totals and curves when rows are archived', () => {
    const history = emptyHistory()
    const first = row(0, 3)
    first.notes[2] = { ...first.notes[2]!, first: false, attempts: 2 }
    const other: PracticeRow = { ...row(1, 2), preferences: { ...preferences, settings: { ...preferences.settings, key: 'G' } } }
    other.notes[1] = { ...other.notes[1]!, first: false, correct: false, missed: true, attempts: 0 }
    history.rows = [first, other, ...Array.from({ length: HISTORY_LIMITS.rows - 2 }, (_, index) => row(index + 2, 0))]
    insertPracticeRow(history, row(HISTORY_LIMITS.rows))
    const filter = { ...EMPTY_FILTER, configuration: practiceConfigurationKey(preferences) }
    expect(history.archivedNotes).toBe(3)
    expect(historyTotals(history, EMPTY_FILTER).all).toMatchObject({ notes: 6, first: 4 })
    expect(historyTotals(history, filter).all).toMatchObject({ notes: 4, first: 3 })
    expect(historyCurve(history, filter, true)).toMatchObject([{ from: 0, to: 1, totals: { notes: 3, first: 2 } }, { from: 1, to: 2, totals: { notes: 1, first: 1 } }])
    const otherFilter = { ...EMPTY_FILTER, configuration: practiceConfigurationKey(other.preferences) }
    expect(historyTotals(history, otherFilter).all).toMatchObject({ notes: 2, first: 1 })
    expect(historyCurve(history, otherFilter, true)).toMatchObject([{ from: 0, to: 1, totals: { notes: 2, first: 1 } }])
    expect(parsePracticeBackup(JSON.stringify(history))).toEqual(history)
    // Earlier archives are cleared while recent rows survive.
    for (const key of Object.keys(history.archive)) if (key.includes('/configuration/')) delete history.archive[key]
    for (const point of history.points) point.contexts = Object.fromEntries(Object.entries(point.contexts).map(([key, totals]) => [key.split('/').slice(0, 4).join('/'), totals]))
    clearIncompatiblePracticeArchive(history)
    expect(history.archivedNotes).toBe(0)
    expect(historyTotals(history, EMPTY_FILTER).all).toMatchObject({ notes: 3, first: 2 })
    expect(historyTotals(history, filter).all).toMatchObject({ notes: 1, first: 1 })
    expect(historyCurve(history, filter, true)).toMatchObject([{ from: 0, to: 1, totals: { notes: 1, first: 1 } }])
    expect(parsePracticeBackup(JSON.stringify(history))).toEqual(history)
  })
  it('clears note-based archives without erasing recent row records', () => {
    const history = emptyHistory()
    const saved = totalNotes(row(0, 3).notes)
    history.rows = [row(1)]
    history.archive = { 'all/all/all/all/total/all': saved }
    history.archivedNotes = 3
    history.points = [{ from: 0, to: 3, totals: saved, contexts: { 'keyboard/free/movable/C': saved } }]
    clearIncompatiblePracticeArchive(history)
    expect(history.archivedNotes).toBe(0)
    expect(historyTotals(history, EMPTY_FILTER).all).toMatchObject({ notes: 1, first: 1 })
    expect(historyCurve(history)).toMatchObject([{ from: 0, to: 1, totals: { notes: 1 } }])
    const snapshot = JSON.stringify(history)
    clearIncompatiblePracticeArchive(history)
    expect(JSON.stringify(history)).toBe(snapshot)
  })
  it('uses exact total duration for speed and weighted averages for combined rows', () => {
    const history = emptyHistory()
    history.rows = [row(0, 2), row(1, 1)]
    history.rows[1]!.notes[0]!.responseMs = 1000
    expect(practiceSpeed(historyTotals(history, EMPTY_FILTER).all!)).toBe(120)
    expect(historyCurve(history)).toMatchObject([
      { from: 0, to: 1, totals: { notes: 2, speedNotes: 2, durationMs: 500 } },
      { from: 1, to: 2, totals: { notes: 1, speedNotes: 1, durationMs: 1000 } },
    ])
    const interrupted = { ...row(2).notes[0]!, interrupted: true }
    expect(practiceSpeed(totalNotes([interrupted]))).toBeUndefined()
    history.rows = Array.from({ length: 300 }, (_, i) => row(i, i % 2 + 1))
    const curve = historyCurve(history)
    expect(curve).toHaveLength(256)
    expect(curve.at(-1)!.to).toBe(300)
    expect(curve.reduce((n, p) => n + p.totals.notes, 0)).toBe(450)
    expect(curve.every(p => practiceSpeed(p.totals) === 240)).toBe(true)
    // A row using more than one input still occupies one horizontal position.
    history.rows = [row(0, 2)]
    history.rows[0]!.notes[1]!.input = 'button'
    expect(historyCurve(history, EMPTY_FILTER, true)[0]!.to).toBe(1)
    expect(historyCurve(history, { ...EMPTY_FILTER, input: 'keyboard' }, true)[0]!.to).toBe(1)
  })
  it('preserves row counts and weighted speed across archived configuration groups', () => {
    const history = emptyHistory()
    history.rows = Array.from({ length: HISTORY_LIMITS.rows + 300 }, (_, i) => ({
      ...row(i, 2), preferences: { ...preferences, soundEnabled: i % 2 === 0,
        settings: { ...preferences.settings, key: i % 3 === 0 ? 'G' : 'C' } },
    }))
    insertPracticeRow(history, row(HISTORY_LIMITS.rows + 300, 2))
    const snapshot = JSON.stringify(history)
    clearIncompatiblePracticeArchive(history)
    expect(JSON.stringify(history)).toBe(snapshot)
    const filter = { ...EMPTY_FILTER, configuration: practiceConfigurationKey(preferences) }
    const curve = historyCurve(history, filter, true)
    expect(curve.length).toBeLessThanOrEqual(256)
    const expected = Math.floor((HISTORY_LIMITS.rows + 300) * 2 / 3) + 1
    expect(curve.at(-1)!.to).toBe(expected)
    expect(curve.reduce((sum, point) => sum + point.totals.notes, 0)).toBe(expected * 2)
    expect(practiceSpeed(historyTotals(history, filter).all!)).toBe(240)
    expect(curve.every(point => practiceSpeed(point.totals) === 240)).toBe(true)
    expect(JSON.stringify(history)).toBe(snapshot)
    expect(parsePracticeBackup(snapshot)).toEqual(history)
  })
  it('describes actual rhythms and merges tied continuations into one practice note', () => {
    const music = { source: '{key=C} {4/4}\nN: 1~ | 1 2 3 4', answers: [] }
    music.source = '{key=C} {4/4}\nN: 1^ 2 3~ | 3 (4 5) 6 7'
    const metadata = describePracticeNotes(music)
    expect(metadata).toHaveLength(7)
    expect(metadata[2]!.rhythms).toContain('tie')
    expect(metadata[3]!.rhythms).toContain('eighth')
    const generated = generateSightReadingRound({ ...DEFAULT_SIGHT_READING_SETTINGS, rhythms: ['triplet', 'dotted', 'tie'] }, () => .5)
    const actual = describePracticeNotes(generated)
    expect(actual).toHaveLength(generated.answers.length)
    expect(actual.some(note => note.rhythms.includes('triplet'))).toBe(true)
    expect(actual.some(note => note.rhythms.includes('dotted'))).toBe(true)
  })
  it('validates backups before replacing stored history', () => {
    const history = emptyHistory()
    insertPracticeRow(history, row(0))
    expect(parsePracticeBackup(JSON.stringify(history))).toEqual(history)
    expect(() => parsePracticeBackup('{"version":2}')).toThrow()
    const note = history.rows[0]!.notes[0]!
    note.target = { ...note.target, degree: 99 }
    expect(() => parsePracticeBackup(JSON.stringify(history))).toThrow()
  })
  it('summarizes first accuracy, corrections and exact attempts independently', () => {
    const notes = row(0, 3).notes
    notes[1] = { ...notes[1]!, first: false, attempts: 3 }
    notes[2] = { ...notes[2]!, first: false, correct: false, attempts: 0, missed: true }
    expect(totalNotes(notes)).toMatchObject({ notes: 3, first: 1, correct: 2, missed: 1, attempts: 4 })
  })
  it('excludes known waiting intervals and retains new rows from long-running sessions', () => {
    const saved: PracticeRow[] = []
    const recorder = new SightReadingRecorder(preferences, value => saved.push(value))
    recorder.append([a], details.slice(0, 1), [1])
    recorder.start(100)
    recorder.pause(120)
    recorder.resume(500)
    recorder.attempt(0, 60, 600)
    recorder.complete(0, 600)
    expect(saved[0]!.notes[0]!.responseMs).toBe(120)
    recorder.append([b], details.slice(1), [1])
    recorder.resume(1000)
    recorder.attempt(1, 62, 1100)
    recorder.complete(1, 1100)
    expect(saved[1]!.notes[0]).toMatchObject({ responseMs: 100, streak: 2 })
    const history = emptyHistory()
    history.archivedBefore = 1000
    insertPracticeRow(history, { ...row(1), createdAt: 1, endedAt: 1100 })
    expect(history.rows).toHaveLength(1)
  })
  it('keeps archived totals filterable by key and ignores older partial updates', () => {
    const history = emptyHistory()
    const complete = row(0)
    insertPracticeRow(history, complete)
    insertPracticeRow(history, { ...complete, complete: false })
    expect(history.rows[0]!.complete).toBe(true)
    history.rows = Array.from({ length: HISTORY_LIMITS.rows }, (_, index) => row(index))
    insertPracticeRow(history, { ...row(HISTORY_LIMITS.rows), preferences: { ...preferences, settings: { ...preferences.settings, key: 'G' } } })
    expect(historyTotals(history, { ...EMPTY_FILTER, key: 'C' }).all!.notes).toBe(HISTORY_LIMITS.rows)
    expect(historyTotals(history, { ...EMPTY_FILTER, key: 'G' }).all!.notes).toBe(1)
  })

})

it('counts misses once, averages absolute tap offsets and groups only by rhythm level and tempo', () => {
  const history = emptyHistory()
  const p = { ...preferences, mode: 'rhythm' as const, settings: { ...preferences.settings, tempo: 60 as const } }
  const recorder = new SightReadingRecorder(p, row => insertPracticeRow(history, row))
  const notes = [0, 1, 2].map(start => ({ start, end: start + 1, pitch: 60, channel: 0, velocity: 64 }))
  recorder.append([a, a, a], notes.map(note => ({ ...note, rhythms: [] })), [2, 3])
  recorder.start(0)
  const clock = startTimedSightReading(notes, 60, 0, false, true, recorder.timed, true)
  clock.tap(50)
  clock.tap(970)
  clock.advance(2200)
  clock.advance(3000)
  const configuration = practiceConfigurationKey({ ...p, settings: { ...p.settings, key: 'G', lastHole: 8 } })
  const filter = { ...EMPTY_FILTER, configuration }
  expect(historyTotals(history, filter).all).toMatchObject({ first: 2, notes: 3, onsetTotal: 80, onsetCount: 2, missed: 1 })
  expect(historyCurve(history, filter, true)).toHaveLength(2)
  expect(practiceConfigurationKey({ ...p, settings: { ...p.settings, tempo: 70 } })).not.toBe(configuration)
})

it('counts each ear answer and includes wrong answer times across display and tempo changes', () => {
  const history = emptyHistory()
  const p = { ...preferences, mode: 'ear' as const }
  const recorder = new SightReadingRecorder(p, row => insertPracticeRow(history, row))
  recorder.answerEar(a, 72, 700)
  recorder.answerEar(b, 60, 1300)
  const configuration = practiceConfigurationKey({ ...p, settings: { ...p.settings, tempo: 80, rhythms: [] } })
  const filter = { ...EMPTY_FILTER, configuration }
  expect(historyTotals(history, filter).all).toMatchObject({ first: 1, notes: 2, durationMs: 2000, speedNotes: 2 })
  expect(historyCurve(history, filter, true)).toHaveLength(2)
})

it('counts repeated degrees separately while keeping one score per phrase', () => {
  const history = emptyHistory()
  const p = { ...preferences, mode: 'ear' as const, ear: { difficulty: '困难' as const, length: 3 } }
  const recorder = new SightReadingRecorder(p, row => insertPracticeRow(history, row))
  recorder.answerEar(a, 62, 700, false, { '0-2': 2, '1-1': 1 })
  recorder.answerEar(b, 62, 900, true, { '0-0': 2, '1-1': 1 })
  const restored = parsePracticeBackup(JSON.stringify(history))
  const filter = { ...EMPTY_FILTER, configuration: practiceConfigurationKey(p) }
  expect(historyTotals(restored, filter).all).toMatchObject({
    notes: 2, first: 1, earPairs: { '0-2': 2, '0-0': 2, '1-1': 2 },
  })
})
