export type BeatSound = 'strong' | 'weak' | 'silent'
export type MetronomeSettings = { bpm: number; accents: BeatSound[] }
export const METRONOME_BEATS = [2, 3, 4, 6] as const
export function defaultAccents(beats: number): BeatSound[] {
  return Array.from({ length: beats }, (_, index) => index === 0 || (beats === 6 && index === 3) ? 'strong' : 'weak')
}
