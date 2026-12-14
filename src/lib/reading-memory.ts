import { clampPlaybackBpm, PLAYBACK_TRANSPOSE_MAX, PLAYBACK_TRANSPOSE_MIN } from './renderer-settings'

export type ReadingMemory = { measure?: string; bpm: number | null; transpose: number }
const prefix = 'm3n:reading:'
const recentKey = (works: boolean) => prefix + (works ? 'recent-works' : 'recent-scores')

export function recentScores(works: boolean): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(recentKey(works)) ?? '[]')
    return Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string'))].slice(0, 3) : []
  } catch { return [] }
}

export function recordVisit(id: string) {
  const works = id.startsWith('works:')
  const ids = [id, ...recentScores(works).filter(value => value !== id)]
  try { localStorage.setItem(recentKey(works), JSON.stringify(ids.slice(0, 3))) } catch { /* Optional storage. */ }
}

export function readMemory(id?: string): ReadingMemory {
  if (id) try {
    const { measure, bpm, transpose } = JSON.parse(localStorage.getItem(prefix + 'score:' + id) ?? '{}')
    return {
      measure: typeof measure === 'string' ? measure : undefined,
      bpm: Number.isFinite(bpm) && bpm > 0 ? clampPlaybackBpm(bpm) : null,
      transpose: Number.isInteger(transpose) && transpose >= PLAYBACK_TRANSPOSE_MIN && transpose <= PLAYBACK_TRANSPOSE_MAX ? transpose : 0,
    }
  } catch { /* A damaged record affects only this score. */ }
  return { bpm: null, transpose: 0 }
}

export function writeMemory(id: string, memory: ReadingMemory) {
  try { localStorage.setItem(prefix + 'score:' + id, JSON.stringify(memory)) } catch { /* Optional storage. */ }
}
