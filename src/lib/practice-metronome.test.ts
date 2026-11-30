import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PracticeMetronome } from './practice-metronome'

class FakeSource {
  buffer!: { duration: number; getChannelData: () => Float32Array }
  loop = false
  connect = vi.fn()
  disconnect = vi.fn()
  start = vi.fn()
  stop = vi.fn()
}
class FakeContext {
  static latest: FakeContext
  currentTime = 0
  sampleRate = 48000
  state = 'suspended'
  destination = {}
  output = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }
  createGain() { return this.output }
  sources: FakeSource[] = []
  onstatechange: (() => void) | null = null
  constructor() { FakeContext.latest = this }
  async resume() { this.state = 'running' }
  async close() { this.state = 'closed' }
  createBuffer(_channels: number, length: number, rate: number) {
    const data = new Float32Array(length)
    return { duration: length / rate, getChannelData: () => data }
  }
  createBufferSource() { const source = new FakeSource(); this.sources.push(source); return source }
}
beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

it('keeps an entire accented bar looping without JS timers or animation callbacks', async () => {
  const beat = vi.fn()
  const engine = new PracticeMetronome({ bpm: 120, accents: ['strong', 'weak', 'strong'] }, beat)
  await engine.start()
  const context = FakeContext.latest
  const source = context.sources[0]!
  expect(source.loop).toBe(true)
  expect(source.buffer.duration).toBe(1.5)
  const data = source.buffer.getChannelData()
  const energy = (offset: number) => data.slice(offset, offset + 7680).reduce((sum, sample) => sum + sample * sample, 0)
  expect(energy(0)).toBeGreaterThan(1)
  expect(energy(24000)).toBeGreaterThan(1)
  expect(data.slice(0, 24000)).toEqual(data.slice(48000, 72000))
  expect(data.slice(0, 7680)).not.toEqual(data.slice(24000, 31680))
  for (const offset of [0, 24000, 48000]) {
    expect(data.slice(offset + 7680, offset + 24000).every(sample => sample === 0)).toBe(true)
  }
  // Simulate a minute without any main-thread callback: audio keeps looping.
  context.currentTime = 60.03
  expect(engine.elapsedSeconds).toBeCloseTo(60)
  expect(context.sources).toHaveLength(1)
  expect(source.stop).not.toHaveBeenCalled()
  engine.stop()
  expect(source.stop).toHaveBeenCalledOnce()
  expect(engine.running).toBe(false)
})

it('switches tempo on the next audible beat, replaces queued edits and resets new meters', async () => {
  const engine = new PracticeMetronome({ bpm: 120, accents: ['strong', 'weak', 'weak', 'weak'] }, vi.fn())
  await engine.start()
  const context = FakeContext.latest
  context.currentTime = .2
  engine.update({ bpm: 240, accents: ['strong', 'weak', 'weak', 'weak'] })
  expect(context.sources[1]!.start).toHaveBeenCalledWith(.53, .25)
  expect(context.sources[0]!.stop).toHaveBeenLastCalledWith(.53)
  engine.update({ bpm: 180, accents: ['strong', 'weak', 'weak'] })
  expect(context.sources[1]!.stop).toHaveBeenCalledWith()
  expect(context.sources[2]!.start).toHaveBeenCalledWith(.53, 0)
  context.currentTime = .7
  engine.update({ bpm: 180, accents: ['weak', 'strong', 'weak'] })
  expect(context.sources[3]!.start).toHaveBeenCalledWith(.53 + 1 / 3, 1 / 3)
  engine.stop()
})

it('reports audio interruption immediately and does not count suspended wall time', async () => {
  const interrupted = vi.fn()
  const engine = new PracticeMetronome({ bpm: 60, accents: ['strong', 'weak'] }, vi.fn(), interrupted)
  await engine.start()
  const context = FakeContext.latest
  context.currentTime = 2.03
  context.state = 'suspended'
  context.onstatechange!()
  expect(interrupted).toHaveBeenCalledOnce()
  expect(engine.running).toBe(false)
  expect(engine.elapsedSeconds).toBeCloseTo(2)
  engine.stop()
  expect(context.onstatechange).toBeNull()
})

it('leaves silent beats entirely empty while preserving their duration and beat position', async () => {
  const onBeat = vi.fn()
  let animate: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', vi.fn(callback => { animate = callback; return 1 }))
  const engine = new PracticeMetronome({ bpm: 120, accents: ['strong', 'silent', 'weak'] }, onBeat)
  await engine.start()
  const context = FakeContext.latest
  const source = context.sources[0]!
  const data = source.buffer.getChannelData()
  expect(source.buffer.duration).toBe(1.5)
  expect(data.slice(24000, 48000).every(sample => sample === 0)).toBe(true)
  context.currentTime = .6
  animate!(0)
  expect(onBeat).toHaveBeenLastCalledWith(1)
  expect(engine.elapsedSeconds).toBeCloseTo(.57)
  engine.stop()
})
