import assert from 'node:assert/strict'
import { SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core'
import { expect, test } from 'vitest'
import { createSyntheticSoundFont } from './synthetic-soundfont'

test('default synthetic tone covers the keyboard and renders sustained notes and releases', async () => {
  const bytes = createSyntheticSoundFont()
  expect(bytes.byteLength).toBeLessThan(800_000)
  const bank = SoundBankLoader.fromArrayBuffer(bytes)
  expect(bank.presets).toHaveLength(1)
  expect(bank.samples.length).toBeGreaterThan(0)
  expect(bank.presets[0].program).toBe(0)
  for (let key = 21; key <= 108; key++) {
    for (const velocity of [1, 64, 127]) {
      expect(bank.presets[0].getVoiceParameters(key, velocity).length).toBeGreaterThan(0)
    }
  }
  const synth = new SpessaSynthProcessor(44100, { effectsEnabled: false })
  await synth.processorInitialized
  synth.soundBankManager.addSoundBank(bank, 'piano')
  try {
    const left = new Float32Array(128)
    const right = new Float32Array(128)
    for (const key of [21, 60, 108]) {
      for (const velocity of [32, 96, 127]) {
        synth.stopAllChannels(true)
        synth.noteOn(0, key, velocity)
        let energy = 0
        // Eight seconds traverses even the longest bass attack and loop.
        for (let block = 0; block < 2757; block++) {
          left.fill(0)
          right.fill(0)
          synth.process(left, right)
          if (!left.every(Number.isFinite) || !right.every(Number.isFinite)) assert.fail(`Nonfinite PCM: key ${key}, velocity ${velocity}, block ${block}`)
          for (const value of left) energy += value * value
        }
        expect(energy).toBeGreaterThan(0.0001)
        synth.noteOff(0, key)
        for (let block = 0; block < 1034; block++) {
          left.fill(0)
          right.fill(0)
          synth.process(left, right)
        }
        expect(synth.voiceCount).toBe(0)
      }
    }
  } finally {
    synth.destroySynthProcessor()
  }
}, 30_000)

test('digital keys blend a shared string body with band-limited digital voices', () => {
  const bank = SoundBankLoader.fromArrayBuffer(createSyntheticSoundFont())
  expect(bank.samples).toHaveLength(9)
  const sample = bank.samples[0]!
  expect(sample.originalKey).toBe(60)
  for (let key = 0; key <= 127; key++) {
    for (const velocity of [1, 80, 127]) {
      expect(bank.presets[0]!.getVoiceParameters(key, velocity)).toHaveLength(2)
    }
  }
  for (const sample of bank.samples) {
    const period = (sample.loopEnd - sample.loopStart) / 2
    const audio = sample.getAudioData()
    expect(audio.slice(sample.loopStart, sample.loopStart + period)).toEqual(audio.slice(sample.loopStart + period, sample.loopEnd))
    expect(audio.slice(0, sample.loopEnd).every(Number.isFinite)).toBe(true)
  }
  for (const sample of bank.samples.slice(1)) {
    const period = (sample.loopEnd - sample.loopStart) / 2
    expect(sample.sampleRate / period).toBeCloseTo(440 * 2 ** ((sample.originalKey - 69) / 12), 6)
  }
})

test('generated banks are cached without sharing transferable buffers', () => {
  const first = createSyntheticSoundFont(), second = createSyntheticSoundFont()
  expect(first).not.toBe(second)
  assert.deepEqual(new Uint8Array(first), new Uint8Array(second))
})
