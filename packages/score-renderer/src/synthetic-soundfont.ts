import { BasicInstrument, BasicPreset, BasicSample, BasicSoundBank, GeneratorTypes, SampleTypes } from 'spessasynth_core'

const SAMPLE_RATE = 44100
const REED_HARMONICS = [[1, 1], [2, 0.12], [3, 0.24], [4, 0.035], [5, 0.04]] as const
const timecents = (seconds: number) => Math.round(1200 * Math.log2(seconds))
let cachedBank: ArrayBuffer | undefined

/** Generate the audition's plucked string and its quiet, decaying harmonic layer. */
function stringSample(key: number) {
  const frequency = 440 * 2 ** ((key - 69) / 12)
  const period = Math.max(2, Math.round(SAMPLE_RATE / frequency - 0.5))
  const loopStart = Math.ceil(1.25 * SAMPLE_RATE / period) * period
  const loopEnd = loopStart + period * 2
  const string = new Float32Array(loopStart)
  let seed = 314159
  for (let i = 0; i < period; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    string[i] = seed / 2147483648 - 1
  }
  for (let i = period; i < loopStart; i++) {
    string[i] = 0.999 * (string[i - period]! + (string[i - period + 1] ?? 0)) * 0.5
  }

  // Match the audition's low-pass filter, including its low resonance.
  const cutoff = Math.min(SAMPLE_RATE * 0.49, Math.max(1100, Math.min(3000, frequency * 5)) * 1.2)
  const omega = 2 * Math.PI * cutoff / SAMPLE_RATE
  const cosine = Math.cos(omega)
  const alpha = Math.sin(omega) / (2 * 0.55)
  const a0 = 1 + alpha
  const b0 = (1 - cosine) / (2 * a0)
  const b1 = (1 - cosine) / a0
  const a1 = -2 * cosine / a0
  const a2 = (1 - alpha) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const audio = new Float32Array(loopEnd)
  for (let i = 0; i < loopStart; i++) {
    const input = string[i]!
    const filtered = b0 * input + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = input; y2 = y1; y1 = filtered
    const phase = 2 * Math.PI * frequency * i / SAMPLE_RATE
    let harmonics = 0
    for (const [harmonic, level] of REED_HARMONICS) {
      if (frequency * harmonic < SAMPLE_RATE * 0.45) harmonics += level * Math.sin(phase * harmonic)
    }
    const reed = 0.08 * (0.3 + 0.7 * Math.exp(-i / SAMPLE_RATE / 0.28)) * harmonics
    audio[i] = 1.8 * filtered + reed
  }
  // The final two cycles provide a continuous sustain after the sampled attack.
  audio.copyWithin(loopStart, loopStart - period, loopStart)
  audio.copyWithin(loopStart + period, loopStart, loopStart + period)
  return { audio, loopStart, loopEnd }
}

/** Procedural version of the audition's "弦音 A", with no downloaded samples. */
export function createSyntheticSoundFont() {
  if (cachedBank) return cachedBank.slice(0)
  const bank = new BasicSoundBank('sf2')
  const instrument = new BasicInstrument()
  instrument.name = 'Plucked string A'
  instrument.globalZone.setGenerator(GeneratorTypes.sampleModes, 1)
  instrument.globalZone.setGenerator(GeneratorTypes.attackVolEnv, timecents(0.009))
  instrument.globalZone.setGenerator(GeneratorTypes.decayVolEnv, timecents(5.5))
  instrument.globalZone.setGenerator(GeneratorTypes.sustainVolEnv, 220)
  instrument.globalZone.setGenerator(GeneratorTypes.releaseVolEnv, timecents(0.22))
  instrument.globalZone.setGenerator(GeneratorTypes.initialAttenuation, 0)
  // A single middle-register waveform keeps its harmonic character consistent
  // when the SoundFont player transposes it across the keyboard.
  const root = 60
  const { audio, loopStart, loopEnd } = stringSample(root)
  const sample = new BasicSample('String A', SAMPLE_RATE, root, 0, SampleTypes.monoSample, loopStart, loopEnd)
  sample.setAudioData(audio, SAMPLE_RATE)
  bank.addSamples(sample)
  const zone = instrument.createZone(sample)
  zone.keyRange = { min: 0, max: 127 }
  zone.velRange = { min: 0, max: 127 }
  bank.addInstruments(instrument)
  const preset = new BasicPreset(bank)
  preset.name = 'Plucked string A'
  preset.createZone(instrument)
  bank.addPresets(preset)
  bank.soundBankInfo.name = 'M3N Plucked String A'
  bank.flush()
  cachedBank = bank.writeSF2()
  // AudioWorklet transfers can detach buffers, so keep the cached copy private.
  return cachedBank.slice(0)
}
