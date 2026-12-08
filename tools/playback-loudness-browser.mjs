import { preparePianoVelocity } from '../packages/score-renderer/src/piano-velocity.ts'
import { BasicSoundBank, SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core'
import { createSyntheticSoundFont } from '../packages/score-renderer/src/synthetic-soundfont.ts'
import { createPlaybackMastering } from '../packages/score-renderer/src/playback-mastering.ts'
import { PeakLimiter } from '../packages/score-renderer/src/peak-limiter.ts'

const rate = 48000
const patterns = {
  phrase: { seconds: 0.25, notes: [48, 55, 60, 64, 67, 72, 76, 79, 84].map(pitch => [pitch]) },
  sustain: { seconds: 1, notes: [[48], [60], [72], [84]] },
  chord: { seconds: 1, notes: [[48, 52, 55, 60, 64, 67]] },
}
function render(synth, velocity, pattern) {
  const blocks = Math.round(pattern.seconds * rate / 128)
  const length = blocks * 128 * pattern.notes.length
  const left = new Float32Array(length), right = new Float32Array(length)
  for (const [index, pitches] of pattern.notes.entries()) {
    synth.stopAllChannels(true)
    for (const pitch of pitches) synth.noteOn(0, pitch, velocity)
    for (let block = 0; block < blocks; block++) {
      const offset = (index * blocks + block) * 128
      synth.process(left.subarray(offset, offset + 128), right.subarray(offset, offset + 128))
    }
  }
  return { left, right }
}
async function measure(tone, { left, right }, reference = false) {
  const context = new OfflineAudioContext(2, left.length, rate)
  const buffer = context.createBuffer(2, left.length, rate)
  buffer.copyToChannel(left, 0); buffer.copyToChannel(right, 1)
  const source = context.createBufferSource(); source.buffer = buffer
  const graph = createPlaybackMastering(context, tone)
  // The previous graph had unity tone trim and no external makeup gain.
  if (reference) { graph.input.gain.value = 1; graph.output.gain.value = 1 }
  source.connect(graph.input); graph.output.connect(context.destination); source.start()
  const rendered = await context.startRendering()
  const l = rendered.getChannelData(0), r = rendered.getChannelData(1)
  const outLeft = new Float32Array(l.length), outRight = new Float32Array(l.length)
  new PeakLimiter(rate).process(l, r, outLeft, outRight)
  let energy = 0, peak = 0, inputEnergy = 0
  for (let i = 0; i < l.length; i++) {
    energy += outLeft[i] ** 2 + outRight[i] ** 2
    inputEnergy += l[i] ** 2 + r[i] ** 2
    peak = Math.max(peak, Math.abs(outLeft[i]), Math.abs(outRight[i]))
  }
  return { rmsDb: 10 * Math.log10(energy / (2 * l.length)), peak,
    limiterLossDb: 10 * Math.log10(inputEnergy / energy) }
}
export async function auditTone(tone) {
  await BasicSoundBank.isSF3DecoderReady
  const data = tone === 'synth' ? createSyntheticSoundFont() : await (await fetch(`/banks/${tone}.sf3`)).arrayBuffer()
  const bank = SoundBankLoader.fromArrayBuffer(tone === 'piano' ? preparePianoVelocity(data) : data)
  // Dry voices keep calibration independent of reverb tails and chorus phase.
  // The live E2E audit separately covers the default effects and final worklet.
  const synth = new SpessaSynthProcessor(rate, { effectsEnabled: false })
  await synth.processorInitialized
  synth.soundBankManager.addSoundBank(bank, tone)
  synth.controllerChange(0, 7, 100)
  const rows = []
  try {
    for (const velocities of [[36, 60], [88, 96], [114, 127]]) {
      // Synthesize in deterministic order; each native graph owns independent
      // buffers and state. Limit concurrent offline graphs to two velocities.
      const pending = velocities.flatMap(velocity => Object.entries(patterns).map(async ([pattern, settings]) => {
        const pcm = render(synth, velocity, settings)
        const metrics = await measure(tone, pcm)
        const baseline = velocity === 96 && pattern !== 'chord' ? await measure(tone, pcm, true) : undefined
        return { tone, velocity, pattern, ...metrics, baseline }
      }))
      rows.push(...await Promise.all(pending))
    }
  } finally { synth.destroySynthProcessor() }
  return rows
}
