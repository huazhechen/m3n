import { analyzeM3N, compileScorePerformance, type ScoreDocument } from '@m3n/notation'
import { scoreDisplayDocument } from '../src/lib/score-display-document.js'
import { gunzipSync, strFromU8 } from 'fflate'
import { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel } from '../src/lib/harmonica-scales.js'
import { loadCatalog } from './library.js'

export { loadCatalog, searchCatalog, catalogGroups, readSetting, writeSetting, readScoreFavorites, writeScoreFavorites } from './library.js'

declare const wx: {
  getFileSystemManager(): { readFileSync(path: string): ArrayBuffer }
  createWebAudioContext(): AudioContext
}

let sourcesRequest: Promise<Record<string, string>> | undefined
export async function readScore(slug: string) {
  const catalog = await loadCatalog()
  const entry = catalog.scores.find(score => score.slug === slug)
  if (!entry) throw new Error('曲目不存在。')
  sourcesRequest ??= Promise.resolve().then(() => {
    const bytes = wx.getFileSystemManager().readFileSync('library/scores.gz.br')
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
export { METRONOME_BEATS, defaultAccents } from '../src/lib/metronome-settings.js'
export { PRACTICE_TIME_KEY, localDay, readPracticeDays, addPracticeTime, formatPracticeTime } from '../src/lib/practice-time.js'
