import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StartupCue } from './startup-cue.js'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); vi.stubGlobal('window', globalThis) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const setup = (padding = 0) => {
  const starts: number[] = []
  const context = {
    get currentTime() { return Date.now() / 1000 }, sampleRate: 48000, destination: {},
    createBuffer: (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ connect() {}, disconnect() {}, addEventListener() {}, start(at: number) { starts.push(at) }, stop() {} }),
  } as unknown as AudioContext
  return { cue: new StartupCue(context, padding), starts }
}
it('schedules exactly three equally timed pulses and ends on the following beat', async () => {
  const { cue, starts } = setup(), listener = vi.fn()
  const playing = cue.play(120, listener)
  expect(listener).toHaveBeenLastCalledWith(1)
  await vi.advanceTimersByTimeAsync(1500); await playing
  expect(starts).toEqual([0, 0.5, 1])
  expect(listener.mock.calls.map(([beat]) => beat)).toEqual([1, 2, 3, null])
  expect(cue.active).toBe(false)
})
it('keeps the same visual beat boundaries without an audio clock', async () => {
  await vi.advanceTimersByTimeAsync(60_009)
  const cue = new StartupCue(), listener = vi.fn()
  const playing = cue.play(60, listener)
  await vi.advanceTimersByTimeAsync(3_000); await playing
  expect(listener.mock.calls.map(([beat]) => beat)).toEqual([1, 2, 3, null])
})
it.each([0.5, 0.75])('waits %s beats before the pickup while keeping the click grid continuous', async padding => {
  const { cue, starts } = setup(padding), listener = vi.fn()
  const playing = cue.play(60, listener)
  await vi.advanceTimersByTimeAsync(3000)
  expect(starts).toEqual([0, 1, 2, 3])
  expect(listener).toHaveBeenLastCalledWith(null)
  expect(cue.active).toBe(true)
  await vi.advanceTimersByTimeAsync(padding * 1000 - 10)
  expect(cue.active).toBe(true)
  await vi.advanceTimersByTimeAsync(10); await playing
  expect(cue.active).toBe(false)
  expect(listener.mock.calls.map(([beat]) => beat)).toEqual([1, 2, 3, null])
})
it('preserves elapsed fractional beats when tempo changes during the padding', async () => {
  const { cue, starts } = setup(0.75)
  const playing = cue.play(60, vi.fn())
  await vi.advanceTimersByTimeAsync(3250)
  cue.setTempo(120)
  await vi.advanceTimersByTimeAsync(240)
  expect(cue.active).toBe(true)
  await vi.advanceTimersByTimeAsync(10); await playing
  expect(starts).toEqual([0, 1, 2, 3])
})
it('can cancel during padding and starts a fresh count-in on replay', async () => {
  const { cue } = setup(0.5), listener = vi.fn()
  const playing = cue.play(60, listener)
  await vi.advanceTimersByTimeAsync(3200)
  cue.cancel(); await playing
  expect(cue.active).toBe(false)
  const replay = cue.play(60, listener)
  expect(listener).toHaveBeenLastCalledWith(1)
  await vi.advanceTimersByTimeAsync(3500); await replay
  expect(cue.active).toBe(false)
})
it('cancels scheduled sound and visual pulses without completing later', async () => {
  const { cue } = setup(), listener = vi.fn()
  const playing = cue.play(60, listener)
  cue.cancel(); await playing
  await vi.advanceTimersByTimeAsync(4000)
  expect(listener.mock.calls.map(([beat]) => beat)).toEqual([1, null])
})
it('changes tempo using the elapsed audio beat rather than restarting the three pulses', async () => {
  const { cue } = setup(), listener = vi.fn()
  const playing = cue.play(60, listener)
  await vi.advanceTimersByTimeAsync(500)
  cue.setTempo(120)
  await vi.advanceTimersByTimeAsync(1250); await playing
  expect(listener.mock.calls.map(([beat]) => beat)).toEqual([1, 2, 3, null])
})
