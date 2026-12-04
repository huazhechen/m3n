import { compileScorePerformance, type ScoreDocument } from '@m3n/notation'
import { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel } from '../src/lib/harmonica-scales.js'

export { loadCatalog, searchCatalog, catalogGroups, readSetting, writeSetting, readScoreFavorites, writeScoreFavorites } from './library.js'

declare const wx: {
  getFileSystemManager(): { readFileSync(path: string): ArrayBuffer }
  createWebAudioContext(): AudioContext
}

export { readScore, scoreDisplayDocument } from './score.js'

export { NativePlaybackScore } from '@m3n/score-core/playback'
export { createRealtimePlayer, createPracticeMetronome, PLAYBACK_TONES, isPlaybackTone } from './audio.js'
export function compilePlayback(document: ScoreDocument) { return compileScorePerformance(document) }
export function createAudioContext() {
  if (typeof wx.createWebAudioContext !== 'function') throw new Error('当前微信版本不支持音频播放。')
  return wx.createWebAudioContext()
}
export { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel }

export { METRONOME_BEATS, defaultAccents } from '../src/lib/metronome-settings.js'
export { PRACTICE_TIME_KEY, localDay, readPracticeDays, addPracticeTime, formatPracticeTime } from '../src/lib/practice-time.js'
