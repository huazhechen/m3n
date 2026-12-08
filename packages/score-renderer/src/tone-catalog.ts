export const PLAYBACK_TONES = [
  { value: 'synth', label: '合成' }, { value: 'piano', label: '钢琴' },
  { value: 'harmonica', label: '口琴' }, { value: 'guitar', label: '吉他' },
  { value: 'violin', label: '小提琴' }, { value: 'flute', label: '长笛' },
  { value: 'soft-piano', label: '柔和钢琴' },
  { value: 'soft-piano-long', label: '柔和钢琴·长尾' },
  { value: 'electric-piano', label: '电钢琴' },
  { value: 'vibraphone', label: '颤音琴' },
  { value: 'nylon-guitar', label: '尼龙吉他' },
] as const
export type PlaybackTone = typeof PLAYBACK_TONES[number]['value']
export type InstrumentTone = Exclude<PlaybackTone, 'synth'>
export function isPlaybackTone(value: unknown): value is PlaybackTone {
  return PLAYBACK_TONES.some(tone => tone.value === value)
}
export type ToneLoadProgress = { tone: InstrumentTone; completed: number; total: number; stage: 'download' | 'ready' }
