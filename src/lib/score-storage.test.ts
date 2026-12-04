import { afterEach, expect, it, vi } from 'vitest'
import { LOCAL_SCORES_KEY, listLocalScores, loadLocalScore, saveLocalScore } from './local-scores'
import { clearScoreDraft, loadScoreDraft, saveScoreDraft } from './score-drafts'
import { readScoreFavorites, writeScoreFavorites } from './score-favorites'

afterEach(() => vi.unstubAllGlobals())

it('opens existing browser records and keeps work identity, drafts and favorites after saving', () => {
  const original = { id: 'local-legacy', source: '{1=C}\n{4/4}\nN: 1 2 3 4 |||', createdAt: new Date(100).toISOString() }
  const values = new Map([[LOCAL_SCORES_KEY, JSON.stringify([original])]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  })
  expect(loadLocalScore(original.id)).toEqual(original)
  saveScoreDraft('N: 4 3 2 1 |||', original.id)
  writeScoreFavorites(new Set([original.id]))
  const revision = saveLocalScore(loadScoreDraft(original.id)!.source, 200, original.id)
  clearScoreDraft(original.id)
  expect(listLocalScores()).toEqual([{ ...original, source: revision.source, updatedAt: new Date(200).toISOString() }])
  expect(readScoreFavorites()).toEqual(new Set([original.id]))
  expect(loadScoreDraft(original.id)).toBeNull()
  expect(JSON.parse(values.get(LOCAL_SCORES_KEY)!)).toEqual(listLocalScores())
  expect(values.get('m3n:score-favorites')).toBe(JSON.stringify([original.id]))
})

it('accesses browser storage on use and preserves failure behavior when access is denied', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => { throw new Error('Storage denied') },
    setItem: () => { throw new Error('Storage denied') },
    removeItem: () => { throw new Error('Storage denied') },
  })
  expect(listLocalScores()).toEqual([])
  expect(loadScoreDraft()).toBeNull()
  expect(readScoreFavorites()).toEqual(new Set())
  expect(() => saveLocalScore('N: 1 2 3 4 |||')).toThrow('保留原始浏览器数据')
  expect(() => saveScoreDraft('N: 1 2 3 4 |||')).toThrow('草稿未能保存')
  expect(writeScoreFavorites(new Set(['local-example']))).toBe(false)
  expect(() => clearScoreDraft()).not.toThrow()
})
