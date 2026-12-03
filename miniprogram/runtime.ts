import { analyzeM3N, compileScorePerformance, type ScoreDocument, type PresetScoreMetadata } from '@m3n/notation'
import { matchesScoreSearch, sortScoresByTitle, favoriteFirst, groupScoreCards } from '@m3n/score-core/library'
import { createScoreFavorites } from '@m3n/score-core/local'
import { scoreDisplayDocument } from '../src/lib/score-display-document.js'
import { gunzipSync, strFromU8 } from 'fflate'
import { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel } from '../src/lib/harmonica-scales.js'

declare const wx: {
  getStorageSync(key: string): unknown
  setStorageSync(key: string, value: string): void
  removeStorageSync(key: string): void
  request(options: Record<string, unknown>): { abort(): void }
  createWebAudioContext(): AudioContext
}

const origin = 'https://score.cheesefans.com'
type CatalogScore = PresetScoreMetadata & { sourcePath: string; titleSortKey: string; category?: { id: string; title: string; order: number; itemOrder: number } }
type Catalog = { scores: CatalogScore[]; bundles: { sources: { url: string; bytes: number } } }

function request<T>(url: string, responseType: 'text' | 'arraybuffer' = 'text') {
  return new Promise<T>((resolve, reject) => wx.request({
    url, method: 'GET', responseType, timeout: 30000,
    success: (result: { statusCode: number; data: T }) => result.statusCode >= 200 && result.statusCode < 300
      ? resolve(result.data) : reject(new Error(`请求失败（${result.statusCode}）`)),
    fail: (error: Error) => reject(error),
  }))
}

let catalogRequest: Promise<Catalog> | undefined
export function loadCatalog() {
  catalogRequest ??= request<string>(`${origin}/score-catalog.json`).then(value => {
    const catalog = typeof value === 'string' ? JSON.parse(value) as Catalog : value as unknown as Catalog
    if (!Array.isArray(catalog.scores) || !catalog.bundles?.sources?.url) throw new Error('曲库目录格式无效。')
    return catalog
  }).catch(error => { catalogRequest = undefined; throw error })
  return catalogRequest
}

export async function searchCatalog(query = '') {
  const catalog = await loadCatalog()
  const scores = catalog.scores.filter(score => matchesScoreSearch({ ...score, isLocal: false, hasLyrics: Boolean(score.hasLyrics), hasBass: Boolean(score.hasBass), keySignature: score.keySignature ?? '', timeSignature: score.timeSignature ?? '' }, query))
  return sortScoresByTitle(scores)
}

let sourcesRequest: Promise<Record<string, string>> | undefined
export async function readScore(slug: string) {
  const catalog = await loadCatalog()
  const entry = catalog.scores.find(score => score.slug === slug)
  if (!entry) throw new Error('曲目不存在。')
  const path = catalog.bundles.sources.url
  if (!path.startsWith('/assets/') || path.includes('..')) throw new Error('谱源包地址无效。')
  sourcesRequest ??= request<ArrayBuffer>(origin + path, 'arraybuffer').then(bytes => {
    return JSON.parse(strFromU8(gunzipSync(new Uint8Array(bytes)))) as Record<string, string>
  }).catch(error => { sourcesRequest = undefined; throw error })
  const source = (await sourcesRequest)[entry.sourcePath]
  if (typeof source !== 'string') throw new Error('曲目源文件缺失。')
  return analyzeM3N(source).score
}

export { layoutMiniScore, drawScorePage, scoreImageSize } from './canvas-score.js'

export { createRealtimePlayer, createPracticeMetronome } from './audio.js'
export function compilePlayback(document: ScoreDocument) { return compileScorePerformance(document) }
export function createAudioContext() {
  if (typeof wx.createWebAudioContext !== 'function') throw new Error('当前微信版本不支持音频播放。')
  return wx.createWebAudioContext()
}
export { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel }

export { scoreDisplayDocument }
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

export { METRONOME_BEATS, defaultAccents } from '../src/lib/metronome-settings.js'
export { PRACTICE_TIME_KEY, localDay, readPracticeDays, addPracticeTime, formatPracticeTime } from '../src/lib/practice-time.js'
