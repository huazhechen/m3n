import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { testRoot } from './test-sandbox.mjs'
const runtime = readFileSync(resolve(testRoot, 'shared/runtime.js'), 'utf8')
function loadRuntime(wx, timers = {}) {
  const module = { exports: {} }
  runInNewContext(runtime, { module, exports: module.exports,
    wx, console: { ...console, info() {}, group() {}, groupEnd() {}, groupCollapsed() {} }, ArrayBuffer, Uint8Array,
    WebAssembly: undefined, WXWebAssembly: {
      Memory: WebAssembly.Memory, Table: WebAssembly.Table,
      instantiate(path, imports) {
        assert.equal(path, 'shared/vorbis.wasm')
        return WebAssembly.instantiate(readFileSync(resolve(testRoot, path)), imports)
      },
    }, setTimeout, clearTimeout, setInterval, clearInterval, ...timers })
  return module.exports
}
function nativeAudio() {
  const processors = []
  const hits = []
  const parameter = () => ({ value: 0, setTargetAtTime() {} })
  const node = () => ({ connect() {}, disconnect() {} })
  const audio = {
    currentTime: 0, sampleRate: 44100, destination: {}, closes: 0, hits,
    resume: async () => {}, close: async () => { audio.closes++ },
    createGain: () => ({ ...node(), gain: parameter() }),
    createBiquadFilter: () => ({ ...node(), frequency: parameter(), Q: parameter() }),
    createDynamicsCompressor: () => ({ ...node(), threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter() }),
    createBuffer: (_channels, length, rate) => {
      const data = new Float32Array(length)
      return { duration: length / rate, getChannelData: () => data }
    },
    createBufferSource: () => {
      const source = { ...node(), buffer: null, start() { hits.push(source.buffer) }, stop() {} }
      return source
    },
    createScriptProcessor: () => { const processor = node(); processors.push(processor); return processor },
    render() {
      const left = new Float32Array(1024), right = new Float32Array(1024)
      const buffer = { getChannelData: channel => channel === 0 ? left : right }
      processors[0].onaudioprocess({ outputBuffer: buffer })
      const output = [new Float32Array(1024), new Float32Array(1024)]
      processors[1].onaudioprocess({ inputBuffer: buffer, outputBuffer: { getChannelData: channel => output[channel] } })
      audio.currentTime += 1024 / audio.sampleRate
      return output
    },
  }
  return audio
}

test('shared synthesis uses WXWebAssembly, cancels startup, resumes notes and drains output', async () => {
  const intervals = new Set()
  const api = loadRuntime({}, {
    setInterval: callback => { intervals.add(callback); return callback },
    clearInterval: callback => intervals.delete(callback),
  })
  const audio = nativeAudio()
  let resume
  audio.resume = () => new Promise(resolve => { resume = resolve })
  let ended = 0
  let position = 0
  let dynamics = false
  const player = api.createRealtimePlayer({
    notes: [{ channel: 0, start: 0, end: 2, pitch: 69, velocity: 96 },
      { channel: 9, start: 0, end: .25, pitch: 37, velocity: 96 }],
    meters: [{ beat: 0, count: 4, unit: 4 }],
    tempos: [{ beat: 0, qpm: 120 }, { beat: 1, qpm: 60 }], beats: 2,
  }, audio, { onTime: seconds => { position = seconds }, onEnded() { ended++ }, dynamicsEnabled: () => dynamics })
  const cancelled = player.play('synth')
  player.pause()
  resume()
  assert.equal(await cancelled, false)
  assert.equal(intervals.size, 0)
  const first = player.play('synth')
  resume()
  assert.equal(await first, true)
  assert.equal(audio.hits.length, 1)
  const hit = audio.hits[0].getChannelData(0)
  assert.ok(hit.every(Number.isFinite) && hit.some(value => value !== 0))
  let energy = 0
  function render(count) {
    for (let block = 0; block < count; block++) {
      for (const samples of audio.render()) {
        assert.ok(samples.every(Number.isFinite))
        assert.ok(samples.every(value => Math.abs(value) <= .94001))
        energy += samples.reduce((sum, value) => sum + value * value, 0)
      }
      for (const tick of intervals) tick()
    }
  }
  render(20)
  assert.ok(energy > .001)
  const pausedAt = position
  player.pause()
  assert.equal(intervals.size, 0)
  dynamics = true
  const resumed = player.play('synth')
  resume()
  assert.equal(await resumed, true)
  const previousEnergy = energy
  render(10)
  assert.ok(position > pausedAt && position < 1)
  assert.ok(energy > previousEnergy + .001)
  render(180)
  assert.equal(ended, 1)
  assert.equal(intervals.size, 0)
  player.destroy()
  player.destroy()
  assert.equal(audio.closes, 1)
  assert.equal(await player.play('synth'), false)
})


test('native metronome schedules silent beats, updates accents without stopping and bounds audio practice time', async () => {
  const intervals = new Set()
  const lights = new Set()
  const api = loadRuntime({}, {
    setInterval: callback => { intervals.add(callback); return callback },
    clearInterval: callback => intervals.delete(callback),
    setTimeout: callback => { lights.add(callback); return callback },
    clearTimeout: callback => lights.delete(callback),
  })
  const frequencies = []
  const beats = []
  const context = {
    currentTime: 0, destination: {}, resume: async () => {}, close: async () => {},
    createGain: () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createOscillator: () => {
      const frequency = { value: 0 }
      return { frequency, connect() {}, disconnect() {}, start() { frequencies.push(frequency.value) }, stop() {} }
    },
  }
  const player = api.createPracticeMetronome(context, beat => beats.push(beat))
  assert.equal(await player.start(60, 2, ['silent', 'weak']), true)
  assert.equal(frequencies.length, 0)
  for (const light of [...lights]) light()
  assert.deepEqual(beats, [0])
  context.currentTime = 1
  for (const tick of intervals) tick()
  assert.deepEqual(frequencies, [880])
  player.update({ bpm: 120, accents: ['strong', 'silent'] })
  context.currentTime = 2
  for (const tick of intervals) tick()
  assert.deepEqual(frequencies, [880, 1320])
  player.stop()
  const elapsed = player.elapsedSeconds
  context.currentTime = 20
  assert.equal(player.elapsedSeconds, elapsed)
  assert.equal(intervals.size, 0)
  player.destroy()
})


test('all five shared SF3 resources decode through WXWebAssembly and produce native sampled audio', async () => {
  const tones = ['piano', 'harmonica', 'guitar', 'violin', 'flute']
  const fs = { readFileSync(path) { return Uint8Array.from(readFileSync(resolve(testRoot, path))).buffer } }
  for (const tone of tones) {
    const directory = tone === 'piano' ? 'tone-piano' : 'tone-instruments'
    assert.deepEqual(readFileSync(resolve(testRoot, directory, tone + '.sf3.br')),
      readFileSync(new URL('../packages/score-renderer/vendor/soundfonts/FluidR3-' + tone + '-q8.sf3', import.meta.url)))
  }
  const miniRequire = { async: async path => {
    const module = { exports: {} }
    runInNewContext(readFileSync(resolve(testRoot, path.replace('../', '')), 'utf8'),
      { module, exports: module.exports, wx: { getFileSystemManager: () => fs } })
    return module.exports
  } }
  const api = loadRuntime({ getFileSystemManager: () => fs }, { require: miniRequire, setInterval: () => 1, clearInterval() {} })
  for (const tone of tones) {
    const audio = nativeAudio()
    const player = api.createRealtimePlayer({
      notes: [{ channel: 0, start: 0, end: 1, pitch: 69, velocity: 96 }],
      meters: [{ beat: 0, count: 4, unit: 4 }], tempos: [{ beat: 0, qpm: 120 }], beats: 1,
    }, audio, { onTime() {}, onEnded() {} })
    try {
      assert.equal(await player.play(tone), true)
      let energy = 0
      for (let block = 0; block < 20; block++) for (const samples of audio.render()) {
        assert.ok(samples.every(Number.isFinite), tone)
        energy += samples.reduce((sum, value) => sum + value * value, 0)
      }
      assert.ok(energy > .001, tone)
    } finally { player.destroy() }
  }
})


test('a packaged decoder failure reports an audio error while the library remains usable', async () => {
  const api = loadRuntime({}, { WXWebAssembly: {
    Memory: WebAssembly.Memory, Table: WebAssembly.Table,
    instantiate: async () => { throw new Error('package read failed') },
  } })
  assert.equal(typeof api.searchCatalog, 'function')
  const audio = nativeAudio()
  const player = api.createRealtimePlayer({
    notes: [{ channel: 0, start: 0, end: 1, pitch: 60, velocity: 96 }],
    meters: [{ beat: 0, count: 4, unit: 4 }], tempos: [{ beat: 0, qpm: 120 }], beats: 1,
  }, audio, { onTime() {}, onEnded() {} })
  try { await assert.rejects(player.play('synth'), /音频解码器加载失败/) }
  finally { player.destroy() }
  assert.equal(audio.closes, 1)
})

test('native transport seeks without sound, changes tempo, transposes pitch and starts metronome', async () => {
  const intervals = new Set()
  const api = loadRuntime({}, { setInterval: f => { intervals.add(f); return f }, clearInterval: f => intervals.delete(f) })
  const audio = nativeAudio()
  let position = 0
  const player = api.createRealtimePlayer({ notes: Array.from({ length: 8 }, (_, i) => ({ channel: 0, start: i, end: i + 1, pitch: 69, velocity: 96 })),
    tempos: [{ beat: 0, qpm: 120 }], meters: [{ beat: 0, count: 4, unit: 4 }], beats: 8 }, audio,
    { onTime: t => { position = t }, onEnded() {} })
  try {
    player.setTranspose(12)
    await player.setTone('synth')
    assert.equal(intervals.size, 0, 'preparing a seek must not start audio')
    player.seek(.25)
    assert.ok(Math.abs(position - 1) < .01, 'seek time=' + position + ',duration=' + player.duration)
    player.setTempo(240)
    player.setMetronomeEnabled(true)
    await player.play('synth')
    let wave = []
    for (let i=0; i<10; i++) { wave.push(...audio.render()[0]); for (const tick of intervals) tick() }
    assert.ok(position > 1.4 && position < 1.5, 'tempo runs at twice the original rate')
    assert.ok(audio.hits.length > 0, 'metronome has scheduled its beat')
    // The synthesizer pitch doubles from A4 to A5, allowing for attack and effects.
    const samples = wave.slice(4096, 8192)
    let frequency = 0, peak = -Infinity
    for (let hz=250; hz<=1200; hz+=5) {
      let real=0, imag=0
      samples.forEach((value, i) => { const phase=2*Math.PI*hz*i/44100; real+=value*Math.cos(phase); imag+=value*Math.sin(phase) })
      const power = real*real + imag*imag
      if (power > peak) { peak = power; frequency = hz }
    }
    assert.ok(frequency > 850 && frequency < 910, 'transposed A5 frequency: ' + frequency)
    player.pause()
    const stopped = player.currentTime
    for (let i=0; i<4; i++) audio.render()
    assert.equal(player.currentTime, stopped)
    player.seek(.5)
    assert.ok(Math.abs(position - 2) < .01)
  } finally { player.destroy() }
})
