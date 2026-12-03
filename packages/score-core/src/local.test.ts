import { expect, it } from 'vitest'
import { createLocalScores, createScoreDrafts, createScoreFavorites, LOCAL_SCORES_KEY, type ScoreStorage } from './local.js'
import { readScoreSource } from './library.js'

it('opens existing browser data through an injected store and retains identity when saving', async () => {
  const original = { id: 'local-legacy', source: '{1=C}\n{4/4}\nN: 1 2 3 4 |||', createdAt: new Date(100).toISOString() }
  const values = new Map([[LOCAL_SCORES_KEY, JSON.stringify([original])]])
  const storage: ScoreStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
  }
  const works = createLocalScores(storage, () => 'local-new')
  const drafts = createScoreDrafts(storage)
  const favorites = createScoreFavorites(storage)
  expect(works.loadLocalScore(original.id)).toEqual(original)
  drafts.saveScoreDraft('N: 4 3 2 1 |||', original.id)
  favorites.writeScoreFavorites(new Set([original.id]))
  const revision = works.saveLocalScore(drafts.loadScoreDraft(original.id)!.source, 200, original.id)
  drafts.clearScoreDraft(original.id)
  const reopened = createLocalScores(storage, () => 'local-unused')
  expect(reopened.listLocalScores()).toEqual([{ ...original, source: revision.source, updatedAt: new Date(200).toISOString() }])
  expect(createScoreFavorites(storage).readScoreFavorites()).toEqual(new Set([original.id]))
  expect(drafts.loadScoreDraft(original.id)).toBeNull()
  const library = { has: (id: string) => id === 'exercise', read: async () => original.source, local: reopened.loadLocalScore }
  expect(await readScoreSource(original.id, library)).toBe(revision.source)
  expect(await readScoreSource('exercise', library)).toBe(original.source)
  expect(await readScoreSource('unknown', library)).toBeNull()
})
