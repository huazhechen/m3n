import { SIGHT_READING_LABEL_MODES, type SightReadingLabelMode } from './sight-reading-labels'
import { DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLES, SIGHT_READING_RHYTHM_LEVELS, SIGHT_READING_TEMPOS, type SightReadingSettings } from './sight-reading'

const storageKey = 'm3n:sight-reading'
export type SightReadingPreferences = {
  ear?: import('./ear-exercise').EarSettings
  meter?: import('./ear-exercise').Meter
  settings: SightReadingSettings
  labelMode: SightReadingLabelMode
  degreeColors: boolean
  soundEnabled: boolean
  microphone: boolean
  continuous: boolean
}

const defaults: SightReadingPreferences = {
  settings: DEFAULT_SIGHT_READING_SETTINGS, labelMode: 'degree', degreeColors: false, soundEnabled: true, microphone: false, continuous: false,
}
const includes = <T>(options: readonly T[], value: unknown): value is T => options.some(option => option === value)

export function readSightReadingPreferences(): SightReadingPreferences {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (!saved || typeof saved !== 'object') return defaults
    const { settings, labelMode, degreeColors, soundEnabled, microphone, continuous } = saved as Record<string, unknown>
    const { key, lastHole, rhythms, tempo } = (settings ?? {}) as Record<string, unknown>
    const rhythmLevel = Array.isArray(rhythms)
      ? SIGHT_READING_RHYTHM_LEVELS.find(level => level.rhythms.length === rhythms.length && level.rhythms.every(value => rhythms.includes(value)))
      : undefined
    return {
      settings: {
        key: includes(SIGHT_READING_KEYS, key) ? key : defaults.settings.key,
        lastHole: includes(SIGHT_READING_LAST_HOLES, lastHole) ? lastHole : defaults.settings.lastHole,
        rhythms: rhythmLevel?.rhythms ?? defaults.settings.rhythms,
        tempo: includes(SIGHT_READING_TEMPOS, tempo) ? tempo : defaults.settings.tempo,
      },
      labelMode: SIGHT_READING_LABEL_MODES.find(option => option.value === labelMode)?.value ?? (labelMode === 'fixed' ? 'pitch' : defaults.labelMode),
      degreeColors: degreeColors === true,
      soundEnabled: soundEnabled !== false,
      microphone: microphone === true,
      continuous: continuous === true,
    }
  } catch { return defaults }
}

export function writeSightReadingPreferences(preferences: SightReadingPreferences) {
  try { localStorage.setItem(storageKey, JSON.stringify(preferences)) } catch { /* Storage is optional. */ }
}
