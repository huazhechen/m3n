export { scoreContinuousReadingLayout as continuousReaderLayout } from '@m3n/numbered-notation/layout'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'

export const PLAYBACK_BPM_KEY = 'm3n:playback-bpm'
export const METRONOME_ENABLED_KEY = 'm3n:metronome-enabled'
export const DYNAMICS_ENABLED_KEY = 'm3n:dynamics-enabled'
export const CHORD_ACCOMPANIMENT_ENABLED_KEY = 'm3n:chord-accompaniment-enabled'
export const RENDER_MODE_KEY = 'm3n:render-mode'
export const COMPACT_LAYOUT_KEY = 'm3n:compact-layout'

export function readCompactLayout(): boolean {
  try { return localStorage.getItem(COMPACT_LAYOUT_KEY) === '1' } catch { return false }
}

const widthConfig = scoreLayoutConfig.pageWidth
export const SCORE_WIDTH_MIN = widthConfig.unit * widthConfig.manualMinimumMultiple
export const SCORE_WIDTH_MAX = widthConfig.unit * widthConfig.manualMaximumMultiple
export const SCORE_WIDTH_STEP = widthConfig.unit / 4
export const SCORE_WIDTH_MULTIPLE_MIN = widthConfig.manualMinimumMultiple
export const SCORE_WIDTH_MULTIPLE_MAX = widthConfig.manualMaximumMultiple
export const CONTINUOUS_READER_DISPLAY_MAXIMUM = widthConfig.maximum
export const DEFAULT_SCORE_WIDTH: number = widthConfig.default

export function clampScoreWidth(width: number, snapToStep = true) {
  if (!Number.isFinite(width)) return DEFAULT_SCORE_WIDTH
  return Math.max(SCORE_WIDTH_MIN, Math.min(SCORE_WIDTH_MAX, (snapToStep ? Math.round(width / SCORE_WIDTH_STEP) * SCORE_WIDTH_STEP : width)))
}

export function scoreWidthMultiple(width: number) {
  return clampScoreWidth(width) / widthConfig.unit
}

export function scoreWidthAtMultiple(multiple: number) {
  return clampScoreWidth(multiple * widthConfig.unit)
}

export function stepScoreWidth(width: number, direction: -1 | 1) {
  const step = direction === 1 ? Math.floor(width / SCORE_WIDTH_STEP) + 1 : Math.ceil(width / SCORE_WIDTH_STEP) - 1
  return clampScoreWidth(step * SCORE_WIDTH_STEP)
}

export const PLAYBACK_BPM_MIN = 10
export const PLAYBACK_BPM_MAX = 360

export function clampPlaybackBpm(value: number) {
  return Math.max(PLAYBACK_BPM_MIN, Math.min(PLAYBACK_BPM_MAX, Math.round(value)))
}

export function readPlaybackBpm(): number | null {
  try {
    const raw = localStorage.getItem(PLAYBACK_BPM_KEY)
    if (raw === null || raw.trim() === '') return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? clampPlaybackBpm(value) : null
  } catch { return null }
}
export const PLAYBACK_TRANSPOSE_MIN = -12
export const PLAYBACK_TRANSPOSE_MAX = 12
export const DEFAULT_PLAYBACK_TRANSPOSE = 0

export type RenderMode = 'paged' | 'continuous'
export const DEFAULT_RENDER_MODE: RenderMode = 'paged'

export function readRendererSetting(key: string, fallback: number, min?: number, max?: number) {
  let value = fallback
  try {
    const raw = localStorage.getItem(key)
    if (raw !== null) {
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) value = parsed
    }
  } catch {
    // 本地存储不可用时使用默认值。
  }
  if (min !== undefined) value = Math.max(min, value)
  if (max !== undefined) value = Math.min(max, value)
  return value
}

export function writeRendererSetting(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // 本地存储不可用时忽略写入。
  }
}

export function readRenderMode(): RenderMode {
  try {
    const raw = localStorage.getItem(RENDER_MODE_KEY)
    return raw === 'paged' || raw === 'continuous' ? raw : DEFAULT_RENDER_MODE
  } catch {
    return DEFAULT_RENDER_MODE
  }
}

export function writeRenderMode(mode: RenderMode) {
  try {
    localStorage.setItem(RENDER_MODE_KEY, mode)
  } catch {
    // 本地存储不可用时忽略写入。
  }
}

export type NotationMode = 'movable' | 'fixed' | 'staff'
export const NOTATION_MODES = [
  { value: 'staff', label: '五线谱' },
  { value: 'movable', label: '首调' },
  { value: 'fixed', label: '固定调' },
] as const
export function readNotationMode(): NotationMode {
  try {
    const mode = localStorage.getItem('m3n:notation-mode')
    if (mode === 'movable' || mode === 'fixed' || mode === 'staff') return mode
    return 'staff'
  } catch { return 'staff' }
}
export function writeNotationMode(mode: NotationMode) {
  try { localStorage.setItem('m3n:notation-mode', mode) } catch { /* Storage is optional. */ }
}
