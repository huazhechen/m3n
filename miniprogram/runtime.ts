import { analyzeM3N, compileScorePerformance, type ScoreDocument, type PresetScoreMetadata } from '@m3n/notation'
import { matchesScoreSearch, sortScoresByTitle, favoriteFirst, groupScoreCards } from '@m3n/score-core/library'
import { createScoreFavorites } from '@m3n/score-core/local'
import { scoreDisplayDocument } from '../src/lib/score-display-document.js'
import { gunzipSync, strFromU8 } from 'fflate'
import { cloud, library } from 'm3n-mini-audio'
import { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel } from '../src/lib/harmonica-scales.js'

declare const wx: {
  getStorageSync(key: string): unknown
  setStorageSync(key: string, value: string): void
  removeStorageSync(key: string): void
  getFileSystemManager(): { readFileSync(path: string): ArrayBuffer; unlinkSync(path: string): void }
  cloud?: { init(options: { env: string }): void; downloadFile(options: { fileID: string; config: { env: string } }): Promise<{ tempFilePath: string; statusCode?: number }> }
  createWebAudioContext(): AudioContext
}

type CatalogScore = PresetScoreMetadata & { sourcePath: string; titleSortKey: string; category?: { id: string; title: string; order: number; itemOrder: number } }
type Catalog = { scores: CatalogScore[]; sourceFile: string }

let cloudInitialized = false
async function downloadLibrary(file: string) {
  if (!/^library\/[a-z]+-[a-f0-9]{24}$/.test(file)) throw new Error('曲库资源地址无效。')
  if (!cloud.env || !cloud.storageRoot) throw new Error('曲库尚未配置云存储。')
  if (!wx.cloud) throw new Error('当前微信版本不支持云存储，请升级微信。')
  if (!cloudInitialized) { wx.cloud.init({ env: cloud.env }); cloudInitialized = true }
  let temporary: string | undefined
  try {
    const result = await wx.cloud.downloadFile({ fileID: cloud.storageRoot.replace(/\/$/, '') + '/' + file, config: { env: cloud.env } })
    temporary = result.tempFilePath
    if (!temporary || (result.statusCode !== undefined && result.statusCode !== 200)) throw new Error('曲库资源下载失败。')
    return wx.getFileSystemManager().readFileSync(temporary)
  } finally {
    if (temporary) { try { wx.getFileSystemManager().unlinkSync(temporary) } catch { /* Temporary cleanup is best effort. */ } }
  }
}

let catalogRequest: Promise<Catalog> | undefined
export function loadCatalog() {
  catalogRequest ??= downloadLibrary(library.catalogFile).then(value => {
    const catalog = JSON.parse(strFromU8(new Uint8Array(value))) as Catalog
    if (!Array.isArray(catalog.scores) || typeof catalog.sourceFile !== 'string') throw new Error('曲库目录格式无效。')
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
  sourcesRequest ??= downloadLibrary(catalog.sourceFile).then(bytes => {
    return JSON.parse(strFromU8(gunzipSync(new Uint8Array(bytes)))) as Record<string, string>
  }).catch(error => { sourcesRequest = undefined; throw error })
  const source = (await sourcesRequest)[entry.sourcePath]
  if (typeof source !== 'string') throw new Error('曲目源文件缺失。')
  return analyzeM3N(source).score
}

export { createRealtimePlayer, createPracticeMetronome, PLAYBACK_TONES, isPlaybackTone } from './audio.js'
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
