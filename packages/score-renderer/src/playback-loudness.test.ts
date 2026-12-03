import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { DEFAULT_PLAYBACK_VELOCITY } from '@m3n/notation'
import { BasicSoundBank, SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core'
import { createSyntheticSoundFont } from './synthetic-soundfont'

test.each(['synth', 'piano', 'harmonica', 'guitar', 'violin', 'flute'])('%s gains audible headroom above the previous default without changing samples', async tone => {
  await BasicSoundBank.isSF3DecoderReady
  const bytes = tone === 'synth' ? new Uint8Array(createSyntheticSoundFont()) : readFileSync(new URL(`../vendor/soundfonts/FluidR3-${tone}-q8.sf3`, import.meta.url))
  const bank = SoundBankLoader.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const synth = new SpessaSynthProcessor(44100, { effectsEnabled: false })
  await synth.processorInitialized
  synth.soundBankManager.addSoundBank(bank, tone)
  try {
    const left = new Float32Array(128), right = new Float32Array(128)
    const energy = (velocity: number) => {
      synth.stopAllChannels(true)
      synth.noteOn(0, 60, velocity)
      let sum = 0
      for (let block = 0; block < 220; block++) {
        left.fill(0); right.fill(0); synth.process(left, right)
        for (const value of left) sum += value * value
      }
      return sum
    }
    const previous = energy(64), current = energy(DEFAULT_PLAYBACK_VELOCITY)
    expect(current).toBeGreaterThan(previous * 1.5)
    expect(Number.isFinite(current)).toBe(true)
  } finally { synth.destroySynthProcessor() }
})
