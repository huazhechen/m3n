import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PracticeMetronome } from './practice-metronome'
import { MediaMetronome } from './media-metronome'
import { metronomeWave } from './metronome-sound'

class FakeAudio {
  static latest: FakeAudio
  loop = false
  preload = ''
  src = ''
  currentTime = 0
  paused = true
  error = null
  onplaying: (() => void) | null = null
  onwaiting: (() => void) | null = null
  onpause: (() => void) | null = null
  onerror: (() => void) | null = null
  onloadedmetadata: (() => void) | null = null
  setAttribute = vi.fn()
  removeAttribute = vi.fn()
  load = vi.fn()
  play = vi.fn(async () => { this.paused = false; this.onloadedmetadata?.(); this.onplaying?.() })
  pause = vi.fn(() => { this.paused = true; this.onpause?.() })
  constructor() { FakeAudio.latest = this }
}
let now = 0
beforeEach(() => {
  now = 0
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:metronome'), revokeObjectURL: vi.fn() })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('encodes audible strong/weak beats and exactly silent beats in native PCM media', async () => {
  const { blob, beatDuration } = metronomeWave({ bpm: 120, accents: ['strong', 'weak', 'silent'] })
  const view = new DataView(await blob.arrayBuffer())
  expect(blob.type).toBe('audio/wav')
  expect(beatDuration).toBe(.5)
  expect(view.getUint32(24, true)).toBe(24000)
  expect(view.getUint32(40, true)).toBe(60 * 24000 * 2)
  const peaks: number[] = []
  for (const beat of [0, 1]) {
    let energy = 0, peak = 0
    for (let frame = 0; frame < 12000; frame++) {
      const sample = view.getInt16(44 + (beat * 12000 + frame) * 2, true) / 32768
      energy += sample * sample
      peak = Math.max(peak, Math.abs(sample))
      if (frame >= 3840 && sample !== 0) throw new Error(`Tail must be silent at frame ${frame}`)
    }
    expect(energy).toBeGreaterThan(1)
    peaks.push(peak)
  }
  expect(peaks[0]).toBeGreaterThan(peaks[1]!)
  expect(new Uint8Array(view.buffer, 44 + 24000 * 2, 12000 * 2).some(Boolean)).toBe(false)
  // Every bar repeats exactly, including the silent beat.
  for (let frame = 0; frame < 36000; frame += 113) expect(view.getInt16(44 + frame * 2, true)).toBe(view.getInt16(44 + (frame + 36000) * 2, true))
})

it('keeps silent beats empty at the maximum tempo without cutting the preceding hit', async () => {
  const { blob, beatDuration } = metronomeWave({ bpm: 360, accents: ['strong', 'silent', 'weak'] })
  const view = new DataView(await blob.arrayBuffer())
  expect(beatDuration).toBe(1 / 6)
  const sample = (frame: number) => view.getInt16(44 + frame * 2, true)
  expect(new Uint8Array(view.buffer, 44 + 4000 * 2, 4000 * 2).some(Boolean)).toBe(false)
  expect(Array.from({ length: 3840 }, (_, frame) => sample(frame)).some(value => value !== 0)).toBe(true)
  expect(Array.from({ length: 3840 }, (_, frame) => sample(frame + 8000)).some(value => value !== 0)).toBe(true)
})

it.each([
  { userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X)', platform: 'iPad', maxTouchPoints: 5 },
  { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 5 },
])('uses real native looping audio on Apple mobile, including desktop mode: $platform', async navigator => {
  vi.stubGlobal('navigator', navigator)
  vi.stubGlobal('AudioContext', vi.fn(() => { throw new Error('Web Audio must not be needed on iPad') }))
  const interrupted = vi.fn()
  const engine = new PracticeMetronome({ bpm: 120, accents: ['strong', 'silent'] }, vi.fn(), interrupted)
  const started = engine.start()
  expect(FakeAudio.latest.play).toHaveBeenCalledOnce() // Still inside the initial user gesture.
  await started
  const audio = FakeAudio.latest
  expect(audio.loop).toBe(true)
  expect(audio.src).toBe('blob:metronome')
  // No timers or animation frames run while the page is in the background.
  now = 125000
  audio.currentTime = 5
  expect(engine.running).toBe(true)
  expect(engine.elapsedSeconds).toBe(125)
  expect(audio.play).toHaveBeenCalledOnce()
  engine.stop()
  expect(interrupted).not.toHaveBeenCalled()
  expect(engine.running).toBe(false)
  expect(audio.pause).toHaveBeenCalledOnce()
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  expect(audio.onpause).toBeNull()
})

it('falls back to native audio without AudioContext', async () => {
  vi.stubGlobal('navigator', { userAgent: 'other', platform: 'Linux', maxTouchPoints: 0 })
  vi.stubGlobal('AudioContext', undefined)
  const engine = new PracticeMetronome({ bpm: 60, accents: ['strong', 'weak'] }, vi.fn())
  await engine.start()
  expect(engine.running).toBe(true)
  engine.stop()
})

it('excludes buffering and paused time and reports external pauses', async () => {
  const interrupted = vi.fn()
  const engine = new MediaMetronome({ bpm: 60, accents: ['strong', 'weak'] }, vi.fn(), interrupted)
  await engine.start()
  now = 2000
  FakeAudio.latest.onwaiting!()
  now = 10000
  expect(engine.elapsedSeconds).toBe(2)
  FakeAudio.latest.onplaying!()
  now = 11000
  FakeAudio.latest.pause()
  expect(interrupted).toHaveBeenCalledOnce()
  expect(engine.running).toBe(false)
  now = 30000
  expect(engine.elapsedSeconds).toBe(3)
  engine.stop()
})

it('applies the latest edit at the next beat and cancels queued changes when stopped', async () => {
  const engine = new MediaMetronome({ bpm: 120, accents: ['strong', 'weak'] }, vi.fn(), vi.fn())
  await engine.start()
  const audio = FakeAudio.latest
  audio.currentTime = .2
  engine.update({ bpm: 240, accents: ['strong', 'silent'] })
  engine.update({ bpm: 180, accents: ['strong', 'silent'] })
  await vi.advanceTimersByTimeAsync(300)
  expect(audio.play).toHaveBeenCalledTimes(2)
  expect(audio.currentTime).toBeCloseTo(1 / 3)
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  engine.update({ bpm: 60, accents: ['strong', 'weak', 'weak'] })
  await vi.advanceTimersByTimeAsync(334)
  expect(audio.currentTime).toBe(0)
  engine.update({ bpm: 90, accents: ['strong', 'weak'] })
  engine.stop()
  await vi.runAllTimersAsync()
  expect(audio.play).toHaveBeenCalledTimes(3)
})

it('cleans up after a rejected native play request', async () => {
  const engine = new MediaMetronome({ bpm: 120, accents: ['strong', 'weak'] }, vi.fn(), vi.fn())
  FakeAudio.latest.play.mockRejectedValueOnce(new Error('Playback denied'))
  await expect(engine.start()).rejects.toThrow('Playback denied')
  engine.stop()
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
})
