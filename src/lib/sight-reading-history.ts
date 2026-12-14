import { compileScorePerformance, parseM3NDocument, scoreEventIds } from '@m3n/notation'
import type { SightReadingAnswer, SightReadingRound } from './sight-reading'
import type { SightReadingPreferences } from './sight-reading-preferences'
import { matchesSightReadingPitch } from './sight-reading'
import { earDifficulty, earLevels } from './ear-exercise'
import { localDay } from './practice-time'

export const HISTORY_LIMITS = { rows: 2000, notes: 50_000, bytes: 8 * 1024 * 1024, points: 256 } as const
export type PracticeInput = 'button' | 'keyboard' | 'harmonica'
export type NoteDetail = { rhythms: string[]; start: number; end: number }
// Sparse counts keyed by target and selected semitones relative to the tonic.
export type EarPairs = Record<string, number>
export type PracticeNote = {
  earPairs?: EarPairs
  target: SightReadingAnswer
  previous?: SightReadingAnswer
  rhythms: string[]
  input: PracticeInput
  attempts: number
  completedAt?: number
  streak?: number
  first: boolean
  correct: boolean
  missed: boolean
  interrupted: boolean
  durationMs?: number
  responseMs?: number
  onsetMs?: number
  previousAction?: { hole: number; breath: 'blow' | 'draw'; pressed: boolean }
  action?: { hole: number; breath: 'blow' | 'draw'; pressed: boolean }
}
export type PracticeRow = {
  id: string
  session: string
  row: number
  createdAt: number
  endedAt: number
  complete: boolean
  continuous: boolean
  preferences: HistoryPreferences
  notes: PracticeNote[]
}
// Fixed histograms keep lifetime statistics bounded. Recent detail supplies exact quantiles.
export const RESPONSE_BOUNDS = [100, 200, 300, 400, 500, 650, 800, 1000, 1250, 1500, 2000, 3000, 5000, 10_000, 30_000, Number.MAX_VALUE]
export type PracticeTotals = {
  earPairs?: EarPairs
  notes: number; first: number; correct: number; missed: number; interrupted: number; attempts: number
  responses: number[]; onsetTotal: number; onsetCount: number; lastAt: number
  maxStreak: number
  speedNotes?: number; durationMs?: number
}
export type HistoryPoint = { from: number; to: number; totals: PracticeTotals; contexts: Record<string, PracticeTotals>; rowCounts?: Record<string, number> }
export type PracticeHistory = {
  version: 1
  rows: PracticeRow[]
  archive: Record<string, PracticeTotals>
  points: HistoryPoint[]
  archivedNotes: number
  watermarks: Record<string, { row: number; createdAt: number }>
  archivedBefore: number
  days: Record<string, Record<string, { notes: number; first: number }>>
}
export type HistoryFilter = { input: string; timing: string; reading: string; key?: string; configuration?: string }
export const EMPTY_FILTER: HistoryFilter = { input: 'all', timing: 'all', reading: 'all' }
export const DIMENSION_NAMES: Record<string, string> = {
  key: '调号', degree: '首调音级', register: '首调音区', position: '五线谱谱位', interval: '音程连接',
  rhythm: '实际节奏', tempo: '速度', range: '出题音域', layout: '按键布局', octave: '八度校验', sound: '按键发声', action: '口琴动作',
}
export const RHYTHM_NAMES: Record<string, string> = {
  quarter: '四分音符', eighth: '八分音符', sixteenth: '十六分音符', long: '长音',
  dotted: '附点', triplet: '三连音', syncopation: '切分', tie: '同音连线',
}

export function emptyTotals(): PracticeTotals {
  return { notes: 0, first: 0, correct: 0, missed: 0, interrupted: 0, attempts: 0,
    responses: Array(RESPONSE_BOUNDS.length).fill(0), onsetTotal: 0, onsetCount: 0, lastAt: 0,
    maxStreak: 0, speedNotes: 0, durationMs: 0 }
}
export function emptyHistory(): PracticeHistory {
  return { version: 1, rows: [], archive: {}, points: [], archivedNotes: 0, watermarks: {}, archivedBefore: 0, days: {} }
}
export function addTotals(a: PracticeTotals, b: PracticeTotals): PracticeTotals {
  let earPairs = a.earPairs
  if (b.earPairs) {
    earPairs = { ...earPairs }
    for (const [pair, count] of Object.entries(b.earPairs)) earPairs[pair] = (earPairs[pair] ?? 0) + count
  }
  return { earPairs, notes: a.notes + b.notes, first: a.first + b.first, correct: a.correct + b.correct,
    missed: a.missed + b.missed, interrupted: a.interrupted + b.interrupted, attempts: a.attempts + b.attempts,
    responses: a.responses.map((value, index) => value + b.responses[index]!),
    onsetTotal: a.onsetTotal + b.onsetTotal, onsetCount: a.onsetCount + b.onsetCount,
    lastAt: Math.max(a.lastAt, b.lastAt), maxStreak: Math.max(a.maxStreak, b.maxStreak),
    speedNotes: (a.speedNotes ?? 0) + (b.speedNotes ?? 0), durationMs: (a.durationMs ?? 0) + (b.durationMs ?? 0) }
}
export function totalNotes(notes: readonly PracticeNote[], at = 0): PracticeTotals {
  let totals = emptyTotals()
  for (const note of notes) {
    const sample = emptyTotals()
    sample.earPairs = note.earPairs
    Object.assign(sample, { notes: 1, first: Number(note.first), correct: Number(note.correct), missed: Number(note.missed),
      interrupted: Number(note.interrupted), attempts: note.attempts, lastAt: at,
      maxStreak: note.streak ?? Number(note.first) })
    const duration = note.durationMs ?? note.responseMs
    if (duration !== undefined && duration > 0 && !note.interrupted) { sample.durationMs = duration; sample.speedNotes = 1 }
    if (note.responseMs !== undefined) sample.responses[RESPONSE_BOUNDS.findIndex(bound => note.responseMs! <= bound)] = 1
    if (note.onsetMs !== undefined) { sample.onsetTotal = Math.abs(note.onsetMs); sample.onsetCount = 1 }
    totals = addTotals(totals, sample)
  }
  return totals
}
export function quantile(values: number[], fraction: number): number | undefined {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}
export function histogramMedian(totals: PracticeTotals): number | undefined {
  const count = totals.responses.reduce((a, b) => a + b, 0)
  if (!count) return undefined
  let sum = 0
  return RESPONSE_BOUNDS.find((_, index) => { sum += totals.responses[index]!; return sum >= count / 2 })
}

export function describePracticeNotes(music: SightReadingRound): NoteDetail[] {
  const score = parseM3NDocument(music.source)
  const ids = new Map([...scoreEventIds(score)].map(([event, id]) => [id, event]))
  const { notes, elements } = compileScorePerformance(score)
  const details: NoteDetail[] = notes.map(note => ({ start: note.start, end: note.end, rhythms: [] }))
  let attack = -1
  for (const element of elements) {
    const index = notes.findIndex(note => Math.abs(note.start - element.start) < 1e-7)
    if (index >= 0) attack = index
    if (attack < 0) continue
    const detail = details[attack]!
    const event = ids.get(element.xmlId)!
    const duration = element.end - element.start
    const tags = detail.rhythms
    tags.push(duration < .3 ? 'sixteenth' : duration < .6 ? 'eighth' : duration < 1.1 ? 'quarter' : 'long')
    if (element.tupletSlot !== undefined) {
      tags.pop()
      tags.push('triplet')
    }
    if (/\./.test(music.source.slice(event.sourceStart, event.sourceEnd))) tags.push('dotted')
    if (Math.abs(element.start % 1 - .5) < 1e-7 && duration >= 1) tags.push('syncopation')
    if (index < 0) tags.push('tie')
    detail.rhythms = [...new Set(tags)]
  }
  return details
}
// Only musical difficulty defines the statistics group.
export type PracticeMode = 'reading' | 'rhythm' | 'ear'
export type HistoryPreferences = SightReadingPreferences & { mode?: PracticeMode }
export function practiceConfigurationKey(p: HistoryPreferences) {
  if (p.mode === 'ear' && p.ear) return ['ear', earLevels.indexOf(earDifficulty(p.ear.difficulty)), p.ear.length].join('_')
  if (p.mode === 'ear') return ['ear', p.settings.key, p.settings.lastHole].join('_')
  if (p.mode === 'rhythm') return [p.meter && p.meter !== '4/4' ? 'rhythm' + p.meter.replace('/', '-') : 'rhythm', p.settings.tempo, [...p.settings.rhythms].sort().join('-') || 'quarter'].join('_')
  return [p.settings.key, p.settings.lastHole, [...p.settings.rhythms].sort().join('-') || 'quarter'].join('_')
}
function coreConfiguration(key: string) { return key.split('_').slice(0, 3).join('_') }
export function practiceSpeed(totals: PracticeTotals): number | undefined {
  return totals.durationMs && totals.speedNotes ? totals.speedNotes * 60_000 / totals.durationMs : undefined
}
function curveContext(row: PracticeRow, note: PracticeNote) {
  return `${context(row, note)}/${practiceConfigurationKey(row.preferences)}`
}
function context(row: PracticeRow, note: PracticeNote) {
  const reading = ['degree', 'movable-solfege'].includes(row.preferences.labelMode) ? 'movable' : 'fixed'
  return `${note.input}/${row.preferences.settings.tempo === 'free' ? 'free' : 'timed'}/${reading}/${row.preferences.settings.key}`
}
export function dimensions(row: PracticeRow, note: PracticeNote): Array<[string, string]> {
  const { target, previous } = note
  const position = target.octave * 7 + 'CDEFGAB'.indexOf(target.name[0]!) - (4 * 7 + 2)
  const interval = previous ? target.movableOctave * 7 + target.degree - previous.movableOctave * 7 - previous.degree : undefined
  const { preferences } = row
  const values: Array<[string, string]> = [
    ['key', preferences.settings.key], ['degree', String(target.degree)], ['register', String(target.movableOctave)],
    ['position', String(position)], ['tempo', String(preferences.settings.tempo)], ['range', String(preferences.settings.lastHole)],
    ['octave', 'class'],
    ['sound', preferences.soundEnabled ? 'on' : 'off'], ...note.rhythms.map(value => ['rhythm', value] as [string, string]),
  ]
  if (interval !== undefined) values.push(['interval', String(interval)])
  if (note.action) {
    values.push(['action', `${note.action.pressed ? '按' : '松'}键${note.action.breath === 'blow' ? '吹' : '吸'}`])
    if (note.previousAction) {
      if (note.action.breath !== note.previousAction.breath) values.push(['action', '吹吸切换'])
      if (note.action.pressed !== note.previousAction.pressed) values.push(['action', '按键切换'])
      values.push(['action', `移孔${Math.abs(note.action.hole - note.previousAction.hole)}`])
    }
  }
  return values
}
export function matchesHistoryFilter(row: PracticeRow, note: PracticeNote, filter: HistoryFilter) {
  return (!filter.configuration || practiceConfigurationKey(row.preferences) === filter.configuration) && context(row, note).split('/').every((value, index) => [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] === 'all' || [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] === value)
}
export function aggregateRows(rows: PracticeRow[], filter: HistoryFilter = EMPTY_FILTER, dimension?: string): Record<string, PracticeTotals> {
  const result: Record<string, PracticeTotals> = {}
  for (const row of rows) for (const note of row.notes) {
    if (!matchesHistoryFilter(row, note, filter)) continue
    const values = dimension ? dimensions(row, note).filter(([name]) => name === dimension).map(([, value]) => value) : ['all']
    for (const value of values) result[value] = addTotals(result[value] ?? emptyTotals(), totalNotes([note], row.endedAt))
  }
  return result
}
export function historyTotals(history: PracticeHistory, filter: HistoryFilter, dimension?: string) {
  const result: Record<string, PracticeTotals> = {}
  for (const [key, totals] of Object.entries(history.archive)) {
    const [input, timing, reading, musicalKey, name, value] = key.split('/')
    if (filter.configuration) {
      if (!dimension && name === 'configuration' && coreConfiguration(value ?? '') === filter.configuration &&
        [input, timing, reading, musicalKey].every((part, index) => [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] === 'all' || [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] === part)) {
        result.all = addTotals(result.all ?? emptyTotals(), totals)
      }
      continue
    }
    if (input === 'all') {
      if (!dimension && filter.input === 'all' && filter.timing === 'all' && filter.reading === 'all' && (!filter.key || filter.key === 'all')) result.all = totals
      continue
    }
    if (!dimension && filter.input === 'all' && filter.timing === 'all' && filter.reading === 'all' && (!filter.key || filter.key === 'all')) continue
    if (name !== (dimension ?? 'total') || [input, timing, reading, musicalKey].some((part, index) => [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] !== 'all' && [filter.input, filter.timing, filter.reading, filter.key ?? 'all'][index] !== part)) continue
    result[value!] = addTotals(result[value!] ?? emptyTotals(), totals)
  }
  for (const [key, totals] of Object.entries(aggregateRows(history.rows, filter, dimension))) result[key] = addTotals(result[key] ?? emptyTotals(), totals)
  return result
}
function archiveRow(history: PracticeHistory, row: PracticeRow) {
  for (const note of row.notes) {
    history.archive['all/all/all/all/total/all'] = addTotals(history.archive['all/all/all/all/total/all'] ?? emptyTotals(), totalNotes([note], row.endedAt))
    const day = localDay(new Date(note.completedAt ?? row.endedAt))
    const groupKey = context(row, note)
    const daily = history.days[day] ?? {}
    const counts = daily[groupKey] ?? { notes: 0, first: 0 }
    daily[groupKey] = { notes: counts.notes + 1, first: counts.first + Number(note.first) }
    history.days[day] = daily
    for (const [name, value] of [['total', 'all'], ['configuration', practiceConfigurationKey(row.preferences)], ...dimensions(row, note)]) {
      const key = `${context(row, note)}/${name}/${value}`
      history.archive[key] = addTotals(history.archive[key] ?? emptyTotals(), totalNotes([note], row.endedAt))
    }
    history.archivedNotes++
  }
  const from = history.points.at(-1)?.to ?? 0
  if (row.notes.length) history.points.push(rowPoint(row, from))
  compactPoints(history.points)
  const days = Object.keys(history.days).sort()
  for (const day of days.slice(0, -366)) delete history.days[day]
  history.watermarks[row.session] = { row: row.row, createdAt: row.endedAt }
  const sessions = Object.entries(history.watermarks).sort((a, b) => a[1].createdAt - b[1].createdAt)
  while (sessions.length > 256) {
    const [id, value] = sessions.shift()!
    history.archivedBefore = Math.max(history.archivedBefore, value.createdAt)
    delete history.watermarks[id]
  }
}
// Note-based archives cannot recover row boundaries. Clear them while keeping
// recent row detail, whose musical configuration remains fully available.
export function clearIncompatiblePracticeArchive(history: PracticeHistory): PracticeHistory {
  if (history.points.every(point => point.rowCounts && Object.keys(point.contexts).every(key => key.split('/').length === 5)) &&
    (history.archivedNotes === 0 || history.points.length > 0)) return history
  history.archive = {}
  history.points = []
  history.archivedNotes = 0
  history.days = {}
  return history
}
export function insertPracticeRow(history: PracticeHistory, row: PracticeRow): PracticeHistory {
  if (!row.notes.length || row.endedAt <= history.archivedBefore || row.row <= (history.watermarks[row.session]?.row ?? -1)) return history
  const previous = history.rows.findIndex(item => item.id === row.id)
  if (previous >= 0) {
    const saved = history.rows[previous]!
    if ((saved.complete && !row.complete) || saved.notes.length > row.notes.length ||
      saved.endedAt > row.endedAt || saved.notes.reduce((sum, note) => sum + note.attempts, 0) > row.notes.reduce((sum, note) => sum + note.attempts, 0)) return history
    history.rows[previous] = row
  }
  else history.rows.push(row)
  history.rows.sort((a, b) => a.createdAt - b.createdAt || a.session.localeCompare(b.session) || a.row - b.row)
  let count = history.rows.reduce((sum, item) => sum + item.notes.length, 0)
  while (history.rows.length > HISTORY_LIMITS.rows || count > HISTORY_LIMITS.notes) {
    const oldest = history.rows.shift()!
    count -= oldest.notes.length
    archiveRow(history, oldest)
  }
  while (new Blob([JSON.stringify(history)]).size > HISTORY_LIMITS.bytes && history.rows.length) archiveRow(history, history.rows.shift()!)
  while (new Blob([JSON.stringify(history)]).size > HISTORY_LIMITS.bytes && history.points.length > 1) {
    compactPoints(history.points, history.points.length - 1)
  }
  const daysByAge = Object.keys(history.days).sort()
  while (new Blob([JSON.stringify(history)]).size > HISTORY_LIMITS.bytes && daysByAge.length) delete history.days[daysByAge.shift()!]
  if (new Blob([JSON.stringify(history)]).size > HISTORY_LIMITS.bytes) throw new Error('练习记录超出存储上限，请清空记录后重试。')
  return history
}
function mergeContexts(a: Record<string, PracticeTotals>, b: Record<string, PracticeTotals>) {
  const result = { ...a }
  for (const [key, value] of Object.entries(b)) result[key] = addTotals(result[key] ?? emptyTotals(), value)
  return result
}
function rowPoint(row: PracticeRow, from: number): HistoryPoint {
  const contexts: Record<string, PracticeTotals> = {}
  for (const note of row.notes) {
    const group = curveContext(row, note)
    contexts[group] = addTotals(contexts[group] ?? emptyTotals(), totalNotes([note], row.endedAt))
  }
  return { from, to: from + 1, totals: totalNotes(row.notes, row.endedAt), contexts,
    rowCounts: { [Object.keys(contexts).sort().join('|')]: 1 } }
}
function compactPoints(points: HistoryPoint[], limit: number = HISTORY_LIMITS.points) {
  while (points.length > limit) {
    // Merge the smallest adjacent spans, keeping recent individual rows and
    // weighted sums without letting the oldest bucket dominate the chart.
    let index = 0
    for (let i = 1; i < points.length - 1; i++) {
      if (points[i + 1]!.to - points[i]!.from < points[index + 1]!.to - points[index]!.from) index = i
    }
    const a = points[index]!, b = points[index + 1]!
    const rowCounts = { ...a.rowCounts }
    for (const [key, count] of Object.entries(b.rowCounts ?? {})) rowCounts[key] = (rowCounts[key] ?? 0) + count
    points.splice(index, 2, { from: a.from, to: b.to, totals: addTotals(a.totals, b.totals),
      contexts: mergeContexts(a.contexts, b.contexts), rowCounts })
  }
}
export function historyCurve(history: PracticeHistory, filter = EMPTY_FILTER, filteredAxis = false, pointLimit: number = HISTORY_LIMITS.points): HistoryPoint[] {
  const matches = (key: string) => {
    const parts = key.split('/')
    return (!filter.configuration || coreConfiguration(parts[4] ?? '') === filter.configuration) &&
      [filter.input, filter.timing, filter.reading, filter.key ?? 'all'].every((value, i) => value === 'all' || value === parts[i])
  }
  const source = [...history.points]
  let count = source.at(-1)?.to ?? 0
  for (const row of history.rows) {
    if (row.notes.length) source.push(rowPoint(row, count++))
  }
  let filteredCount = 0
  const points = source.flatMap(point => {
    const contexts = Object.fromEntries(Object.entries(point.contexts).filter(([key]) => matches(key)))
    const totals = Object.values(contexts).reduce(addTotals, emptyTotals())
    if (!totals.notes) return []
    const rows = Object.entries(point.rowCounts ?? {}).reduce((sum, [keys, n]) => sum + (keys.split('|').some(matches) ? n : 0), 0)
    const from = filteredAxis ? filteredCount : point.from
    filteredCount += rows
    return [{ ...point, from, to: filteredAxis ? filteredCount : point.to, totals, contexts }]
  })
  compactPoints(points, Math.max(1, pointLimit))
  return points
}

export type TimedPracticeObserver = {
  attempt: (index: number, pitch: number, now: number, start: number, correct: boolean) => void
  complete: (index: number, end: number) => void
}
type PendingNote = { note: PracticeNote; done: boolean }
type PendingRow = { number: number; start: number; end: number; notes: PendingNote[] }
export class SightReadingRecorder {
  private session = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  private createdAt = Date.now()
  private rows: PendingRow[] = []
  private nextIndex = 0
  private nextRow = 0
  private previous?: SightReadingAnswer
  private previousAction?: PracticeNote['action']
  private currentAction?: PracticeNote['action']
  private freeSince = 0
  private started = false
  private pausedAt?: number
  private input: PracticeInput
  private preferences: HistoryPreferences
  savedRows = 0
  practiced = 0
  private streak = 0
  private save: (row: PracticeRow) => void
  constructor(preferences: HistoryPreferences, save: (row: PracticeRow) => void) {
    this.save = save
    this.preferences = JSON.parse(JSON.stringify(preferences)) as HistoryPreferences
    this.input = preferences.microphone ? 'harmonica' : 'button'
  }
  answerEar(target: SightReadingAnswer, pitch: number, durationMs: number, correct?: boolean, pairs?: EarPairs) {
    const index = this.nextIndex
    this.append([target], [{ start: 0, end: 0, rhythms: [] }], [1])
    this.attempt(index, pitch, durationMs, 0, correct)
    const pending = this.find(index)!
    pending.note.earPairs = pairs
    pending.note.durationMs = durationMs
    this.complete(index, durationMs)
  }
  append(answers: SightReadingAnswer[], details: NoteDetail[], ends: number[]) {
    let start = 0
    for (const end of ends) {
      const pending = answers.slice(start, end).map((target, index) => {
        const note: PracticeNote = { target, previous: this.previous, rhythms: details[start + index]!.rhythms,
          durationMs: this.preferences.settings.tempo === 'free' ? undefined :
            (details[start + index]!.end - details[start + index]!.start) * 60_000 / this.preferences.settings.tempo,
          input: this.input, attempts: 0, first: false, correct: false, missed: false, interrupted: false }
        this.previous = target
        return { note, done: false }
      })
      this.rows.push({ number: this.nextRow++, start: this.nextIndex, end: this.nextIndex + pending.length, notes: pending })
      this.nextIndex += pending.length
      start = end
    }
  }
  start(now: number) { if (!this.started) { this.freeSince = now; this.started = true } }
  pause(now: number) { if (this.started) this.pausedAt ??= now }
  resume(now: number) {
    if (this.pausedAt !== undefined) { this.freeSince += Math.max(0, now - this.pausedAt); this.pausedAt = undefined }
  }
  setInput(input: PracticeInput, action?: PracticeNote['action']) { this.input = input; this.currentAction = action }
  private find(index: number) {
    const row = this.rows.find(row => row.start <= index && index < row.end)
    return row?.notes[index - row.start]
  }
  attempt(index: number, pitch: number, now: number, start = this.freeSince,
    correct?: boolean, action?: PracticeNote['action']) {
    const pending = this.find(index)
    if (!pending || pending.done) return
    const note = pending.note
    note.completedAt = Date.now()
    const match = correct ?? matchesSightReadingPitch(pitch, note.target.midi, false)
    note.input = this.input
    note.attempts++
    if (note.attempts === 1) {
      note.first = match
      if (pitch !== 0 && this.preferences.settings.tempo !== 'free') note.onsetMs = now - start
    }
    if (match) {
      note.correct = true
      note.responseMs = this.preferences.settings.tempo === 'free' ? Math.max(0, now - start) : undefined
      note.action = action ?? this.currentAction
    }
  }
  complete(index: number, now: number) {
    const pending = this.find(index)
    if (!pending || pending.done) return
    pending.done = true
    pending.note.completedAt = Date.now()
    this.streak = pending.note.first ? this.streak + 1 : 0
    pending.note.streak = this.streak
    pending.note.previousAction = this.previousAction
    this.previousAction = pending.note.action
    pending.note.missed = !pending.note.correct
    if (!pending.note.attempts) pending.note.input = this.input
    this.practiced++
    this.freeSince = now
    if (index + 1 === this.nextIndex) this.pause(now)
    while (this.rows[0]?.notes.every(item => item.done)) {
      const row = this.rows.shift()!
      this.persist(row, true)
      this.savedRows++
    }
  }
  private persist(row: PendingRow, complete: boolean) {
    const notes = row.notes.filter(item => item.done || item.note.attempts > 0).map(item => ({ ...item.note, interrupted: !item.done }))
    if (!notes.length) return
    this.save({ id: `${this.session}:${row.number}`, session: this.session, row: row.number, createdAt: this.createdAt,
      endedAt: Date.now(), continuous: this.preferences.continuous, complete, preferences: this.preferences, notes })
  }
  flush() {
    if (!this.started) return
    for (const row of this.rows) this.persist(row, false)
  }
  readonly timed: TimedPracticeObserver = {
    attempt: (index, pitch, now, start, correct) => this.attempt(index, pitch, now, start, correct),
    complete: (index, end) => this.complete(index, end),
  }
}
