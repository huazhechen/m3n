import { clearIncompatiblePracticeArchive, emptyHistory, HISTORY_LIMITS, insertPracticeRow, type PracticeHistory, type PracticeRow } from './sight-reading-history'

const DATABASE = 'm3n:sight-reading-history'
const STORE = 'history'
function createHistoryStore(key: string) {
  let memory = emptyHistory()
  let database: Promise<IDBDatabase> | undefined
  let queue: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()
  let error = ''
  function changed() { for (const listener of listeners) listener() }
  function subscribePracticeHistory(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }
  function practiceHistoryStatus() { return error }
  function openDatabase(): Promise<IDBDatabase> {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('IndexedDB unavailable')); return }
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); database = undefined }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Database upgrade blocked'))
    }).catch(cause => { database = undefined; throw cause })
    return database
  }
  async function transaction(update?: (history: PracticeHistory) => PracticeHistory): Promise<PracticeHistory> {
    const db = await openDatabase()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, update ? 'readwrite' : 'readonly')
      const store = tx.objectStore(STORE)
      const get = store.get(key)
      let result: PracticeHistory
      get.onsuccess = () => {
        try {
          result = get.result ?? emptyHistory()
          if (update) { result = update(result); store.put(result, key) }
        } catch (cause) { tx.abort(); reject(cause) }
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error ?? new Error('History transaction aborted'))
      tx.onerror = () => reject(tx.error)
    })
  }
  // Failed rows remain available for an explicit retry. The same bounded history
  // model also caps in-memory detail during a storage outage.
  let unsaved = emptyHistory()
  let storedSnapshot = ''
  function savePracticeRow(row: PracticeRow): Promise<void> {
    const operation = queue.then(async () => {
      try {
        insertPracticeRow(unsaved, row)
        if (unsaved.archivedNotes) throw new Error('Unsaved history requires backup')
        const pending = [...unsaved.rows]
        memory = await transaction(history => {
          clearIncompatiblePracticeArchive(history)
          for (const value of pending) insertPracticeRow(history, value)
          return history
        })
        storedSnapshot = JSON.stringify(memory)
        unsaved.rows = []
        error = unsaved.archivedNotes ? '暂存记录已达到明细上限，请重试保存。' : ''
      } catch {
        try { insertPracticeRow(memory, row) } catch { /* Keep the bounded snapshot available for export. */ }
        error = '练习记录暂存于本次页面，本地保存失败。请重试保存。'
      }
      changed()
    })
    queue = operation
    return operation
  }
  async function readPracticeHistory(): Promise<PracticeHistory> {
    await queue
    if (unsaved.archivedNotes) return memory
    try {
      const stored = await transaction(clearIncompatiblePracticeArchive)
      storedSnapshot = JSON.stringify(stored)
      for (const row of unsaved.rows) insertPracticeRow(stored, row)
      memory = stored
      if (!unsaved.rows.length && !unsaved.archivedNotes) error = ''
    } catch { error = '无法读取本地记录，本次练习仍可继续，恢复存储后可重试保存。' }
    return memory
  }
  async function retryPracticeHistory(): Promise<void> {
    await queue
    const pending = unsaved
    if (pending.archivedNotes) {
      try {
        memory = await transaction(stored => {
          if (JSON.stringify(stored) !== (storedSnapshot || JSON.stringify(emptyHistory()))) throw new Error('Concurrent history changes require backup')
          return memory
        })
        unsaved = emptyHistory()
        storedSnapshot = JSON.stringify(memory)
        error = ''
      } catch { error = '暂存记录尚未保存，请恢复本地存储后重试。' }
      changed()
      return
    }
    for (const row of [...pending.rows]) await savePracticeRow(row)
    await readPracticeHistory()
    changed()
  }
  function replacePracticeHistory(history: PracticeHistory): Promise<void> {
    const operation = queue.then(async () => {
      await transaction(() => history)
      memory = history
      storedSnapshot = JSON.stringify(history)
      unsaved = emptyHistory()
      error = ''
      changed()
    })
    queue = operation.catch(() => {})
    return operation
  }

  return { subscribePracticeHistory, practiceHistoryStatus, savePracticeRow, readPracticeHistory, retryPracticeHistory, replacePracticeHistory }
}

export const historyStores = {
  reading: createHistoryStore('state'),
  rhythm: createHistoryStore('rhythm'),
  ear: createHistoryStore('ear'),
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 }
export function parsePracticeBackup(text: string): PracticeHistory {
  if (new Blob([text]).size > HISTORY_LIMITS.bytes) throw new Error('文件超过 8 MiB 上限。')
  const data: unknown = JSON.parse(text)
  const fail = () => { throw new Error('练习记录文件格式无效。') }
  if (!object(data) || data.version !== 1 || !Array.isArray(data.rows) || data.rows.length > HISTORY_LIMITS.rows ||
    !object(data.archive) || !Array.isArray(data.points) || data.points.length > HISTORY_LIMITS.points ||
    !finite(data.archivedNotes) || !finite(data.archivedBefore) || !object(data.watermarks) || !object(data.days)) return fail()
  const pairs = (value: unknown) => value === undefined || (object(value) && Object.entries(value).every(([pair, count]) =>
    /^(?:[0-9]|1[01])-(?:[0-9]|1[01])$/.test(pair) && finite(count) && Number.isInteger(count)))
  const totals = (value: unknown) => object(value) && pairs(value.earPairs) && ['notes', 'first', 'correct', 'missed', 'interrupted', 'attempts', 'onsetTotal', 'onsetCount', 'lastAt', 'maxStreak'].every(key => finite(value[key])) &&
    ['speedNotes', 'durationMs'].every(key => value[key] === undefined || finite(value[key])) &&
    Array.isArray(value.responses) && value.responses.length === 16 && value.responses.every(finite)
  const answer = (value: unknown) => object(value) && Number.isInteger(value.degree) && Number(value.degree) >= 1 && Number(value.degree) <= 7 &&
    finite(value.midi) && Number(value.midi) <= 127 && typeof value.name === 'string' && /^[A-G][♯♭]*$/.test(value.name) && Number.isInteger(value.octave) && Number.isInteger(value.movableOctave) && Math.abs(Number(value.movableOctave)) <= 10
  const validKeys = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']
  let count = 0
  const seen = new Set<string>()
  for (const row of data.rows) {
    if (!object(row) || typeof row.id !== 'string' || typeof row.session !== 'string' || !/^[\w-]+$/.test(row.session) || ['__proto__', 'constructor', 'prototype'].includes(row.session) || row.id !== `${row.session}:${row.row}` || seen.has(row.id) || row.id.length > 150 ||
      !finite(row.row) || !Number.isInteger(row.row) || !finite(row.createdAt) || !finite(row.endedAt) || typeof row.complete !== 'boolean' || typeof row.continuous !== 'boolean' || !Array.isArray(row.notes) || row.notes.length > 1000 || !object(row.preferences)) return fail()
    seen.add(row.id)
    const p = row.preferences
    if (!object(p.settings) || !validKeys.includes(String(p.settings.key)) || ![4, 5, 6, 7, 8].includes(Number(p.settings.lastHole)) ||
      !['free', 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120].includes(p.settings.tempo as string) ||
      !Array.isArray(p.settings.rhythms) || !p.settings.rhythms.every(value => ['eighth', 'sixteenth', 'dotted', 'triplet', 'syncopation', 'tie'].includes(value)) ||
      !['degree', 'pitch', 'movable-solfege', 'fixed-solfege'].includes(String(p.labelMode)) ||
      !['soundEnabled', 'microphone', 'continuous'].every(key => typeof p[key] === 'boolean')) return fail()
    for (const note of row.notes) {
      if (!object(note) || !pairs(note.earPairs) || !answer(note.target) || (note.previous !== undefined && !answer(note.previous)) || !['button', 'keyboard', 'harmonica'].includes(String(note.input)) ||
        !Array.isArray(note.rhythms) || note.rhythms.length > 8 || !note.rhythms.every(value => ['quarter', 'eighth', 'sixteenth', 'long', 'dotted', 'triplet', 'syncopation', 'tie'].includes(value)) ||
        !finite(note.attempts) || !['first', 'correct', 'missed', 'interrupted'].every(key => typeof note[key] === 'boolean') ||
        (note.durationMs !== undefined && !finite(note.durationMs)) || (note.streak !== undefined && !finite(note.streak)) || (note.completedAt !== undefined && !finite(note.completedAt)) || (note.responseMs !== undefined && !finite(note.responseMs)) || (note.onsetMs !== undefined && (typeof note.onsetMs !== 'number' || !Number.isFinite(note.onsetMs))) ||
        ![note.action, note.previousAction].every(action => action === undefined || (object(action) && finite(action.hole) && Number(action.hole) <= 12 && ['blow', 'draw'].includes(String(action.breath)) && typeof action.pressed === 'boolean'))) return fail()
    }
    count += row.notes.length
  }
  if (!Object.entries(data.days).every(([key, value]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && object(value) && Object.entries(value).every(([group, counts]) => /^(button|keyboard|harmonica)\/(free|timed)\/(movable|fixed)\/(C|G|D|A|E|B|F#|C#|F|Bb|Eb|Ab|Db|Gb|Cb)$/.test(group) && object(counts) && finite(counts.notes) && finite(counts.first))) || Object.keys(data.days).length > 366) return fail()
  if (count > HISTORY_LIMITS.notes || Object.keys(data.archive).length > 25_000 || Object.keys(data.watermarks).length > 256) return fail()
  for (const [key, value] of Object.entries(data.archive)) if (!(key === 'all/all/all/all/total/all') && !/^(button|keyboard|harmonica)\/(free|timed)\/(movable|fixed)\/(C|G|D|A|E|B|F#|C#|F|Bb|Eb|Ab|Db|Gb|Cb)\/(total|key|degree|register|position|interval|rhythm|tempo|range|layout|octave|sound|action|configuration)\/[\w♯♭按松键吹吸移孔切换#-]+$/.test(key) || !totals(value)) return fail()
  for (const [key, value] of Object.entries(data.watermarks)) if (!/^[\w-]{1,100}$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key) || !object(value) || !finite(value.row) || !finite(value.createdAt)) return fail()
  for (const point of data.points) {
    if (!object(point) || !finite(point.from) || !finite(point.to) || point.to <= point.from || !totals(point.totals) || !object(point.contexts) || (point.rowCounts !== undefined && (!object(point.rowCounts) || !Object.values(point.rowCounts).every(finite))) ||
      !Object.entries(point.contexts).every(([key, value]) => /^(button|keyboard|harmonica)\/(free|timed)\/(movable|fixed)\/(C|G|D|A|E|B|F#|C#|F|Bb|Eb|Ab|Db|Gb|Cb)(\/[\w#-]+)?$/.test(key) && totals(value))) return fail()
  }
  return data as PracticeHistory
}
