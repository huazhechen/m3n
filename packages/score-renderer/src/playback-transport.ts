import { BasicMIDI } from 'spessasynth_core'

export function seekTimeAtProgress(duration: number, progress: number) {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  const normalized = Math.max(0, Math.min(1, progress))
  // SpessaSynth cannot seek to the exact end because there is no next event.
  return Math.min(normalized * duration, Math.max(0, duration - 0.001))
}

/** BPM uses the MIDI time signature's denominator, matching the metronome. */
export function playbackRateAtBpm(bpm: number, initialBpm: number) {
  if (!Number.isFinite(bpm) || !Number.isFinite(initialBpm) || initialBpm <= 0) throw new Error('播放速度无效。')
  return Math.max(10, Math.min(360, bpm)) / initialBpm
}

/** Transpose melodic MIDI channels while leaving percussion (channel 10) intact. */
export function transposeMidiData(midi: ArrayBuffer, semitones: number) {
  const shift = Math.max(-12, Math.min(12, Math.trunc(semitones)))
  if (shift === 0) return midi
  const sequence = BasicMIDI.fromArrayBuffer(midi)
  const channels = new Set<number>()
  sequence.tracks.forEach((track) => track.channels.forEach((channel) => channels.add(channel)))
  const changes = new Map<number, { keyShift: number }>()
  channels.forEach((channel) => {
    if (channel !== 9) changes.set(channel, { keyShift: shift })
  })
  if (changes.size === 0) return midi
  sequence.modify({ channels: changes })
  return sequence.writeMIDI()
}

