import type { ScoreStorage } from './local.js'

export type ScoreDraft = { source: string; updatedAt: string }

export function createScoreDrafts(storage: ScoreStorage) {
  function draftKey(scoreId?: string) { return `m3n:draft:${scoreId ?? 'new'}` }

  function loadScoreDraft(scoreId?: string): ScoreDraft | null {
    try {
      const value: unknown = JSON.parse(storage.getItem(draftKey(scoreId)) ?? 'null')
      return value && typeof value === 'object' && 'source' in value && typeof value.source === 'string'
        && 'updatedAt' in value && typeof value.updatedAt === 'string'
        ? { source: value.source, updatedAt: value.updatedAt } : null
    } catch { return null }
  }

  function saveScoreDraft(source: string, scoreId?: string) {
    try {
      storage.setItem(draftKey(scoreId), JSON.stringify({ source, updatedAt: new Date().toISOString() }))
    } catch (cause) {
      throw new Error('草稿未能保存到浏览器，请下载 M3N 文件备份。', { cause })
    }
  }

  function clearScoreDraft(scoreId?: string) {
    try { storage.removeItem(draftKey(scoreId)) } catch { /* Saving the work already succeeded. */ }
  }

  return { loadScoreDraft, saveScoreDraft, clearScoreDraft }
}
