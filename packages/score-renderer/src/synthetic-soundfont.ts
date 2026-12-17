import { BasicInstrument, BasicPreset, BasicSample, BasicSoundBank, GeneratorTypes, SampleTypes } from 'spessasynth_core'

const SAMPLE_RATE = 44100
const REED_HARMONICS = [[1, 1], [2, 0.12], [3, 0.24], [4, 0.035], [5, 0.04]] as const
const DIGITAL_SAMPLE_RATE = 28160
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

/** Integrate the audition's 2:1 frequency modulation into carrier phase. */
function digitalCycle(period: number, frequency: number, seconds: number, harmonics: number) {
  const resolution = 128
  const angular = 2 * Math.PI * frequency
  const decay = 2 * Math.log(25 / 6)
  const time = Math.min(seconds, 0.5)
  const depth = 5 / 4 * Math.exp(-decay * time)
  const offset = 5 / 4 * frequency * 2 * angular / (decay ** 2 + (2 * angular) ** 2)
  const wave = Float64Array.from({ length: resolution }, (_, i) => {
    const phase = 2 * Math.PI * i / resolution
    const modulation = offset - frequency * depth * (decay * Math.sin(2 * phase) + 2 * angular * Math.cos(2 * phase))
      / (decay ** 2 + (2 * angular) ** 2)
    return Math.sin(phase + modulation)
  })
  const cycle = new Float32Array(period)
  // Project onto safe partials before transposition into each keyboard region.
  for (let harmonic = 1; harmonic <= harmonics; harmonic++) {
    let sine = 0, cosine = 0
    for (let i = 0; i < resolution; i++) {
      const phase = 2 * Math.PI * harmonic * i / resolution
      sine += wave[i]! * Math.sin(phase) * 2 / resolution
      cosine += wave[i]! * Math.cos(phase) * 2 / resolution
    }
    for (let i = 0; i < period; i++) {
      const phase = 2 * Math.PI * harmonic * i / period
      cycle[i] = cycle[i]! + sine * Math.sin(phase) + cosine * Math.cos(phase)
    }
  }
  return cycle
}

/** Equal contributions from string A and the audition's digital tone. */
export function createSyntheticSoundFont() {
  if (cachedBank) return cachedBank.slice(0)
  const bank = new BasicSoundBank('sf2')
  const instrument = new BasicInstrument()
  instrument.name = 'Soft digital keys'
  instrument.globalZone.setGenerator(GeneratorTypes.sampleModes, 1)
  instrument.globalZone.setGenerator(GeneratorTypes.initialAttenuation, 0)

  const root = 60
  const { audio, loopStart, loopEnd } = stringSample(root)
  // The two branches each contribute one half. The digital PCM level is one
  // quarter of string PCM, matching their calibrated levels in the audition.
  for (let i = 0; i < audio.length; i++) audio[i] = audio[i]! / 2
  const sample = new BasicSample('String body', SAMPLE_RATE, root, 0, SampleTypes.monoSample, loopStart, loopEnd)
  sample.setAudioData(audio, SAMPLE_RATE)
  bank.addSamples(sample)
  const stringZone = instrument.createZone(sample)
  stringZone.keyRange = { min: 0, max: 127 }
  stringZone.velRange = { min: 0, max: 127 }
  stringZone.setGenerator(GeneratorTypes.attackVolEnv, timecents(0.009))
  stringZone.setGenerator(GeneratorTypes.decayVolEnv, timecents(5.5))
  stringZone.setGenerator(GeneratorTypes.sustainVolEnv, 220)
  stringZone.setGenerator(GeneratorTypes.releaseVolEnv, timecents(0.22))

  for (let register = 0; register < 8; register++) {
    const key = 33 + register * 12
    const frequency = 440 * 2 ** ((key - 69) / 12)
    const period = 512 / 2 ** register
    const min = register === 0 ? 0 : key - 6
    const max = register === 7 ? 127 : key + 5
    const topFrequency = frequency * 2 ** ((max - key) / 12)
    const harmonics = Math.min(15, period / 2 - 1, Math.floor(19845 / topFrequency))
    const frames = Array.from({ length: 17 }, (_, frame) => digitalCycle(period, frequency, frame / 32, harmonics))
    const start = Math.ceil(0.5 * DIGITAL_SAMPLE_RATE / period) * period
    const end = start + 2 * period
    const pcm = Float32Array.from({ length: end }, (_, i) => {
      const position = Math.min(16, i / DIGITAL_SAMPLE_RATE * 32)
      const frame = Math.min(15, Math.floor(position))
      const fraction = position - frame
      return ((1 - fraction) * frames[frame]![i % period]! + fraction * frames[frame + 1]![i % period]!) / 8
    })
    const digital = new BasicSample(`Digital ${key}`, DIGITAL_SAMPLE_RATE, key, 0, SampleTypes.monoSample, start, end)
    digital.setAudioData(pcm, DIGITAL_SAMPLE_RATE)
    bank.addSamples(digital)
    const zone = instrument.createZone(digital)
    zone.keyRange = { min, max }
    zone.velRange = { min: 0, max: 127 }
    zone.setGenerator(GeneratorTypes.attackVolEnv, timecents(0.009))
    zone.setGenerator(GeneratorTypes.decayVolEnv, timecents(1.3 * Math.log(50 / 9)))
    zone.setGenerator(GeneratorTypes.sustainVolEnv, Math.round(-200 * Math.log10(9 / 50)))
    zone.setGenerator(GeneratorTypes.releaseVolEnv, timecents(0.2))
  }
  bank.addInstruments(instrument)
  const preset = new BasicPreset(bank)
  preset.name = 'Soft digital keys'
  preset.createZone(instrument)
  bank.addPresets(preset)
  bank.soundBankInfo.name = 'M3N Soft Digital Keys'
  bank.flush()
  cachedBank = bank.writeSF2()
  return cachedBank.slice(0)
}
