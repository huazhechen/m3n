import { CLAVES, HIGH_WOOD_BLOCK, SIDE_STICK, SAMPLE_RATE } from './metronome-samples-data.js'

const cache = new Map<number, { strong: Float32Array; weak: Float32Array; sideStick: Float32Array }>()

/** Small bundled PCM hits keep native media startup inside the user gesture. */
export function metronomeSamples(sampleRate: number) {
  const existing = cache.get(sampleRate)
  if (existing) return existing
  const decode = (encoded: string) => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
    const view = new DataView(bytes.buffer)
    const original = Float32Array.from({ length: bytes.length / 2 }, (_, index) => view.getInt16(index * 2, true) / 32768)
    if (sampleRate === SAMPLE_RATE) return original
    const result = new Float32Array(Math.ceil(original.length * sampleRate / SAMPLE_RATE))
    for (let frame = 0; frame < result.length; frame++) {
      const position = frame * SAMPLE_RATE / sampleRate
      const index = Math.floor(position), fraction = position - index
      result[frame] = (original[index] ?? 0) * (1 - fraction) + (original[index + 1] ?? 0) * fraction
    }
    return result
  }
  const samples = { strong: decode(CLAVES), weak: decode(HIGH_WOOD_BLOCK), sideStick: decode(SIDE_STICK) }
  cache.set(sampleRate, samples)
  return samples
}
