import type { PlaybackTone } from './tone-catalog.js'
import { PLAYBACK_TONE_GAIN } from './tone-levels.js'

/** Raise listening level independently of MIDI velocity and sample envelopes. */
export const PLAYBACK_MAKEUP_GAIN = 10 ** (6 / 20)

/** Native audio stages shared by live playback and offline signal audits. */
export function createPlaybackMastering(context: BaseAudioContext, tone: PlaybackTone) {
  const trim = context.createGain()
  trim.gain.value = PLAYBACK_TONE_GAIN[tone]
  const highpass = context.createBiquadFilter()
  highpass.type = 'highpass'
  highpass.frequency.value = 25
  highpass.Q.value = Math.SQRT1_2
  const compressor = context.createDynamicsCompressor()
  compressor.threshold.value = -12
  compressor.knee.value = 9
  compressor.ratio.value = 4
  compressor.attack.value = 0.003
  compressor.release.value = 0.12
  const makeup = context.createGain()
  makeup.gain.value = PLAYBACK_MAKEUP_GAIN
  trim.connect(highpass)
  highpass.connect(compressor)
  compressor.connect(makeup)
  return {
    input: trim,
    output: makeup,
    setTone(next: PlaybackTone) { trim.gain.setTargetAtTime(PLAYBACK_TONE_GAIN[next], context.currentTime, 0.02) },
  }
}
