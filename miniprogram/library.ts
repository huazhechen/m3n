import type { PresetScoreMetadata } from '@m3n/notation'
import { matchesScoreSearch, sortScoresByTitle, favoriteFirst, groupScoreCards, scoreTitleInitial } from '@m3n/score-core/library'
import { createScoreFavorites } from '@m3n/score-core/local'
import { strFromU8 } from 'fflate'

declare const wx: {
  getStorageSync(key: string): unknown
  setStorageSync(key: string, value: string): void
  removeStorageSync(key: string): void
  getFileSystemManager(): { readFileSync(path: string): ArrayBuffer }
}

type CatalogScore = PresetScoreMetadata & { sourcePath: string; titleSortKey: string; category?: { id: string; title: string; order: number; itemOrder: number } }
type Catalog = { scores: CatalogScore[] }

let catalogRequest: Promise<Catalog> | undefined
export function loadCatalog() {
  catalogRequest ??= Promise.resolve().then(() => {
    const value = wx.getFileSystemManager().readFileSync('library/catalog.json')
    const catalog = JSON.parse(strFromU8(new Uint8Array(value))) as Catalog
    if (!Array.isArray(catalog.scores)) throw new Error('曲库目录格式无效。')
    return catalog
  }).catch(error => { catalogRequest = undefined; throw error })
  return catalogRequest
}

export async function searchCatalog(query = '') {
  const catalog = await loadCatalog()
  const scores = catalog.scores.filter(score => matchesScoreSearch({ ...score, isLocal: false, hasLyrics: Boolean(score.hasLyrics), hasBass: Boolean(score.hasBass), keySignature: score.keySignature ?? '', timeSignature: score.timeSignature ?? '' }, query))
  return sortScoresByTitle(scores)
}

export function readSetting(key: string, fallback: string) {
  try {
    const value = wx.getStorageSync(key)
    return typeof value === 'string' && value ? value : fallback
  } catch { return fallback }
}
export function writeSetting(key: string, value: string) {
  try { wx.setStorageSync(key, value); return true } catch { return false }
}
export const { readScoreFavorites, writeScoreFavorites } = createScoreFavorites({
  getItem: key => readSetting(key, ''),
  setItem: (key, value) => wx.setStorageSync(key, value),
  removeItem: key => wx.removeStorageSync(key),
})
export function catalogGroups(scores: CatalogScore[], favorites: ReadonlySet<string>, categorized: boolean) {
  const cards = scores.map(score => ({ ...score, key: `preset:${score.slug}`, isLocal: false, favorite: favorites.has(`preset:${score.slug}`) }))
  return groupScoreCards(favoriteFirst(cards, favorites), categorized, favorites)
}

/** Alphabetical groups stay complete; category positions are sampled in display order. */
export function scoreIndex(groups: { initial: string; title: string; items: { title: string; titleSortKey: string }[] }[], capacity: number, alphabetical = false) {
  const entries = groups.flatMap((group, groupIndex) => {
    if (!group.items.length) return []
    // Favorites remain a dedicated leading destination in either mode.
    if (alphabetical || group.initial === '★') return [{ label: group.initial, title: group.title, target: `group-${groupIndex}` }]
    return group.items.map((score, itemIndex) => ({
      label: scoreTitleInitial(score.titleSortKey), title: score.title, target: `score-${groupIndex}-${itemIndex}`,
    }))
  })
  if (alphabetical) return entries
  const count = Math.min(entries.length, Math.max(2, Math.floor(capacity)))
  if (entries.length <= count) return entries
  return Array.from({ length: count }, (_, index) => entries[Math.round(index * (entries.length - 1) / (count - 1))]!)
}

