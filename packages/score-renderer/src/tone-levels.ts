import type { PlaybackTone } from './tone-catalog.js'

/** Fixed, bounded trims from dry short/held notes across C3–C6 at velocity 96.
 * Aim for a broad listening-level band, preserving instrument envelopes rather
 * than forcing plucked tails or individual notes to match sustained tones.
 * See docs/PLAYBACK_AUDIO.md and tools/playback-loudness.test.mjs.
 */
export const PLAYBACK_TONE_GAIN_DB: Record<PlaybackTone, number> = {
  synth: 0, piano: 4, harmonica: 2, guitar: 4, violin: 2, flute: 0,
  'soft-piano': 4, 'soft-piano-long': 4,
  'electric-piano': 4, vibraphone: 0, 'nylon-guitar': 4,
}
export const PLAYBACK_TONE_GAIN = Object.fromEntries(
  Object.entries(PLAYBACK_TONE_GAIN_DB).map(([tone, db]) => [tone, 10 ** (db / 20)]),
) as Record<PlaybackTone, number>
