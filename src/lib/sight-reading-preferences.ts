import { isPlaybackTone, type PlaybackTone } from '@m3n/score-renderer/tones'
import { SIGHT_READING_LABEL_MODES, type SightReadingLabelMode } from './harmonica-sight-reading'
import { DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLES, SIGHT_READING_RHYTHMS, SIGHT_READING_TEMPOS, type SightReadingSettings } from './sight-reading'

const storageKey = 'm3n:sight-reading'
export type SightReadingPreferences = {
  settings: SightReadingSettings
  labelMode: SightReadingLabelMode
  buttonLayout: 'harmonica' | 'sequential'
  tone: PlaybackTone
  microphone: boolean
  continuous: boolean
}

const defaults: SightReadingPreferences = {
  settings: DEFAULT_SIGHT_READING_SETTINGS, labelMode: 'degree', buttonLayout: 'harmonica', tone: 'harmonica', microphone: false, continuous: false,
}
const includes = <T>(options: readonly T[], value: unknown): value is T => options.some(option => option === value)

export function readSightReadingPreferences(): SightReadingPreferences {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (!saved || typeof saved !== 'object') return defaults
    const { settings, labelMode, buttonLayout, buttons, tone, microphone, continuous } = saved as Record<string, unknown>
    const { key, lastHole, rhythms, tempo } = (settings ?? {}) as Record<string, unknown>
    return {
      settings: {
        key: includes(SIGHT_READING_KEYS, key) ? key : defaults.settings.key,
        lastHole: includes(SIGHT_READING_LAST_HOLES, lastHole) ? lastHole : defaults.settings.lastHole,
        rhythms: Array.isArray(rhythms) ? SIGHT_READING_RHYTHMS.map(option => option.value).filter(value => rhythms.includes(value)) : defaults.settings.rhythms,
        tempo: includes(SIGHT_READING_TEMPOS, tempo) ? tempo : defaults.settings.tempo,
      },
      labelMode: SIGHT_READING_LABEL_MODES.find(option => option.value === labelMode)?.value ?? (labelMode === 'fixed' ? 'pitch' : defaults.labelMode),
      buttonLayout: buttonLayout === 'sequential' || (buttonLayout === undefined && buttons === 'names') ? 'sequential' : defaults.buttonLayout,
      tone: isPlaybackTone(tone) ? tone : defaults.tone,
      microphone: microphone === true,
      continuous: continuous === true,
    }
  } catch { return defaults }
}

export function writeSightReadingPreferences(preferences: SightReadingPreferences) {
  try { localStorage.setItem(storageKey, JSON.stringify(preferences)) } catch { /* Storage is optional. */ }
}
