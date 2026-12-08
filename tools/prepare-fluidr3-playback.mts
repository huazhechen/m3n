import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BasicSoundBank, SoundBankLoader, SpessaLog } from 'spessasynth_core'

// Encode directly from the pinned original PCM bank to avoid generation loss.
const root = resolve(import.meta.dirname, '..')
const bytes = await readFile(resolve(process.argv[2] ?? '.tmp/soundfonts/FluidR3_GM.sf2'))
const sourceDigests = [
  'eebdac4b1f95625bf2902b77838769111cb478fb9d2c66aa8e9a8ae80fe7d0c0',
  // FluidR3 GM from got-feedBack/feedBack-soundfonts, release soundfonts-v1.
  '74594e8f4250680adf590507a306655a299935343583256f3b722c48a1bc1cb0',
]
assert(sourceDigests.includes(createHash('sha256').update(bytes).digest('hex')), 'Original FluidR3 checksum mismatch')
SpessaLog.setLogLevel(false, false, false)
const source = SoundBankLoader.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
assert.ok(source.samples.every(sample => !sample.isCompressed), 'Source samples must be original PCM')
await BasicSoundBank.isSF3DecoderReady
const output = resolve(root, 'packages/score-renderer/vendor/soundfonts')
await mkdir(output, { recursive: true })
const tones = [['piano', 0], ['harmonica', 22], ['guitar', 25], ['violin', 40], ['flute', 73],
  ['electric-piano', 4], ['vibraphone', 11], ['nylon-guitar', 24]] as const
const requested = process.argv.slice(3)
for (const tone of requested) assert(tones.some(([name]) => name === tone), `Unknown tone ${tone}`)
for (const [tone, program] of tones) {
  if (requested.length && !requested.includes(tone)) continue
  const preset = source.presets.find(item => item.program === program && item.bankMSB === 0 && item.bankLSB === 0 && !item.isGMGSDrum)
  assert.ok(preset, `Missing original preset ${tone}`)
  const bank = new BasicSoundBank('sf2')
  bank.clonePreset(preset)
  bank.soundBankInfo = { ...source.soundBankInfo, name: `FluidR3 ${tone}` }
  bank.soundBankInfo.comment = 'Original samples, stereo, loops and envelopes; Vorbis q8.'
  bank.presets[0]!.program = 0
  bank.removeUnusedElements()
  bank.flush()
  const lengths = bank.samples.map(sample => sample.getAudioData().length)
  for (const sample of bank.samples) {
    const audio = sample.getAudioData()
    assert.ok(audio.every(Number.isFinite) && audio.some(value => value !== 0), `Invalid sample ${sample.name}`)
    const encoded = execFileSync('python3', [resolve(root, 'tools/encode-vorbis.py'), String(sample.sampleRate), '0.8'], {
      input: Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength), maxBuffer: 16 * 1024 * 1024,
    })
    sample.setCompressedData(encoded)
  }
  const data = bank.writeSF2()
  const verified = SoundBankLoader.fromArrayBuffer(data)
  assert.equal(verified.presets[0]!.program, 0)
  assert.equal(verified.samples.length, bank.samples.length)
  for (const [index, sample] of verified.samples.entries()) {
    const original = bank.samples[index]!
    assert.ok(sample.isCompressed)
    assert.deepEqual([sample.sampleRate, sample.loopStart, sample.loopEnd, sample.sampleType],
      [original.sampleRate, original.loopStart, original.loopEnd, original.sampleType], `${tone} sample geometry`)
    const audio = sample.getAudioData()
    assert.equal(audio.length, lengths[index], `${tone} sample length`)
    assert.ok(audio.every(Number.isFinite) && audio.some(value => value !== 0), `${tone} decoded sample`)
  }
  await writeFile(resolve(output, `FluidR3-${tone}-q8.sf3`), new Uint8Array(data))
  console.log(`${tone} q8 ${(data.byteLength / 1024).toFixed(0)} KiB`)
}
