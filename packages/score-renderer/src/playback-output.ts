import type { PlaybackTone } from './tone-catalog.js'
import { createPlaybackMastering } from './playback-mastering.js'

/** A stereo lookahead limiter protects the shared final mix, including clicks. */
export function createPlaybackOutput(context: AudioContext, tone: PlaybackTone) {
  const mastering = createPlaybackMastering(context, tone)
  const limiter = new AudioWorkletNode(context, 'm3n-output-limiter', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit',
  })
  mastering.output.connect(limiter)
  limiter.connect(context.destination)
  return {
    // Mix clicks after tone-dependent mastering, before the shared peak ceiling.
    metronomeInput: limiter,
    input: mastering.input,
    setTone: mastering.setTone,
  }
}
