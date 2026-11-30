import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PracticeMetronome } from './practice-metronome'

class FakeAudio {
  static latest: FakeAudio
  loop = false
  preload = ''
  src = ''
  currentTime = 0
  paused = true
  muted = false
  readyState = 1
  error = null
  onplaying: (() => void) | null = null
  onwaiting: (() => void) | null = null
  onpause: (() => void) | null = null
  onerror: (() => void) | null = null
  onloadedmetadata: (() => void) | null = null
  setAttribute = vi.fn()
  removeAttribute = vi.fn()
  load = vi.fn()
  play = vi.fn(async () => { this.paused = false; this.onplaying?.() })
  pause = vi.fn(() => { this.paused = true; this.onpause?.() })
  constructor() { FakeAudio.latest = this }
}
class FakeContext {
  static latest: FakeContext
  currentTime = 0
  sampleRate = 24000
  state = 'suspended'
  destination = {}
  output = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }
  createGain() { return this.output }
  onstatechange: (() => void) | null = null
  sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = []
  resume = vi.fn(async () => { this.state = 'running' })
  close = vi.fn(async () => { this.state = 'closed' })
  createBuffer(_channels: number, frames: number) { return { getChannelData: () => new Float32Array(frames) } }
  createBufferSource() {
    const source = { start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: vi.fn(), loop: false, buffer: null }
    this.sources.push(source)
    return source
  }
  constructor() { FakeContext.latest = this }
}
let page: EventTarget & { hidden: boolean }, now = 0
let engines: PracticeMetronome[]
beforeEach(() => {
  now = 0
  engines = []
  page = Object.assign(new EventTarget(), { hidden: false })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('document', page)
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:beat'), revokeObjectURL: vi.fn() })
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => { for (const engine of engines) engine.stop(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function create(interrupted = vi.fn()) {
  const engine = new PracticeMetronome({ bpm: 120, accents: ['strong', 'weak', 'silent', 'weak'] }, vi.fn(), interrupted)
  engines.push(engine)
  return engine
}
async function visibility(hidden: boolean) {
  page.hidden = hidden
  page.dispatchEvent(new Event('visibilitychange'))
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

it('primes media in the click, plays Web Audio in front and transfers phase and accounting both ways', async () => {
  const engine = create()
  const starting = engine.start()
  expect(FakeAudio.latest.play).toHaveBeenCalledOnce()
  expect(FakeAudio.latest.muted).toBe(true)
  expect(FakeContext.latest.resume).toHaveBeenCalledOnce()
  await starting
  const audio = FakeAudio.latest, context = FakeContext.latest
  expect(audio.paused).toBe(true)
  expect(context.sources).toHaveLength(1)
  context.currentTime = .28
  await visibility(true)
  expect(audio.currentTime).toBeCloseTo(.25)
  expect(audio.paused).toBe(false)
  expect(audio.muted).toBe(false)
  expect(context.sources[0]!.stop).toHaveBeenCalledOnce()
  // Time survives multiple native loop wraps without JS callbacks.
  now = 125000
  audio.currentTime = 1.25
  expect(engine.elapsedSeconds).toBeCloseTo(125.25)
  await visibility(false)
  expect(audio.paused).toBe(true)
  expect(context.sources[1]!.start.mock.calls[0]![0]).toBeCloseTo(.31)
  expect(context.sources[1]!.start.mock.calls[0]![1]).toBeCloseTo(1.25)
  context.currentTime = .81
  expect(engine.elapsedSeconds).toBeCloseTo(125.75)
  engine.stop()
  now = 200000
  expect(engine.elapsedSeconds).toBeCloseTo(125.75)
})

it('recovers when Web Audio is suspended before the background event is dispatched', async () => {
  const interrupted = vi.fn(), engine = create(interrupted)
  await engine.start()
  page.hidden = true
  FakeContext.latest.state = 'suspended'
  FakeContext.latest.onstatechange!()
  expect(engine.running).toBe(true)
  await visibility(true)
  expect(FakeAudio.latest.paused).toBe(false)
  expect(interrupted).not.toHaveBeenCalled()
})

it('keeps native audio playing if foreground AudioContext resume is rejected', async () => {
  const interrupted = vi.fn(), engine = create(interrupted)
  await engine.start()
  await visibility(true)
  FakeContext.latest.resume.mockRejectedValueOnce(new Error('Gesture required'))
  await visibility(false)
  expect(engine.running).toBe(true)
  expect(FakeAudio.latest.paused).toBe(false)
  expect(interrupted).not.toHaveBeenCalled()
})

it('keeps Web Audio on a failed native handoff and reports interruption if both are unavailable', async () => {
  const interrupted = vi.fn(), engine = create(interrupted)
  await engine.start()
  FakeAudio.latest.play.mockRejectedValueOnce(new Error('Denied'))
  await visibility(true)
  expect(engine.running).toBe(true)
  expect(interrupted).not.toHaveBeenCalled()
  await visibility(false)
  FakeContext.latest.state = 'suspended'
  FakeAudio.latest.play.mockRejectedValueOnce(new Error('Denied'))
  await visibility(true)
  expect(interrupted).toHaveBeenCalledOnce()
})

it('honors rapid visibility reversal and stop while a media handoff is pending', async () => {
  const engine = create()
  await engine.start()
  let finish!: () => void
  FakeAudio.latest.play.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  await visibility(true)
  await visibility(false)
  finish()
  await visibility(false)
  expect(FakeAudio.latest.paused).toBe(true)
  expect(engine.running).toBe(true)
  FakeAudio.latest.play.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  await visibility(true)
  engine.stop()
  finish()
  await visibility(false)
  expect(FakeAudio.latest.paused).toBe(true)
  expect(engine.running).toBe(false)
})

it('prepares updated tempo and mute settings before the page goes into the background', async () => {
  const engine = create()
  await engine.start()
  engine.update({ bpm: 240, accents: ['silent', 'weak'] })
  const calls = vi.mocked(URL.createObjectURL).mock.calls.length
  expect(calls).toBe(2)
  await visibility(true)
  expect(URL.createObjectURL).toHaveBeenCalledTimes(calls)
  expect(engine.running).toBe(true)
})

it('converts a pending tempo edit by beat phase instead of treating old seconds as the new position', async () => {
  const engine = create()
  await engine.start()
  FakeContext.latest.currentTime = .78 // 1.5 beats at the old 120 BPM.
  engine.update({ bpm: 240, accents: ['strong', 'weak', 'silent', 'weak'] })
  await visibility(true)
  expect(FakeAudio.latest.currentTime).toBeCloseTo(.375)
})

it('coalesces repeated start requests into one audio loop', async () => {
  const engine = create()
  await Promise.all([engine.start(), engine.start()])
  expect(FakeContext.latest.sources).toHaveLength(1)
  expect(FakeAudio.latest.play).toHaveBeenCalledOnce()
})

it('leaves primed and paused native media muted even if the browser resumes the element', async () => {
  const engine = create()
  await engine.start()
  const audio = FakeAudio.latest
  expect(audio.paused).toBe(true)
  expect(audio.muted).toBe(true)
  // Some browsers deliver a late playing event after a previous play/pause.
  audio.paused = false
  audio.onplaying!()
  expect(audio.muted).toBe(true)
  expect(audio.paused).toBe(true)
})

it('keeps the candidate muted until the previous transport has been silenced', async () => {
  const engine = create()
  await engine.start()
  const audio = FakeAudio.latest, context = FakeContext.latest
  let finish!: () => void
  audio.play.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  await visibility(true)
  expect(audio.muted).toBe(true)
  expect(context.output.gain.value).toBe(1)
  // Native playback becoming ready must not sound alongside Web Audio.
  audio.paused = false
  audio.onplaying!()
  expect(audio.muted).toBe(true)
  finish()
  await visibility(true)
  expect(audio.muted).toBe(false)
  expect(context.output.gain.value).toBe(0)
  context.resume.mockImplementationOnce(() => new Promise<void>(resolve => {
    finish = () => { context.state = 'running'; resolve() }
  }))
  await visibility(false)
  expect(audio.muted).toBe(false)
  expect(context.output.gain.value).toBe(0)
  finish()
  await visibility(false)
  expect(audio.muted).toBe(true)
  expect(context.output.gain.value).toBe(1)
  engine.stop()
  expect(audio.muted).toBe(true)
  expect(context.output.gain.value).toBe(0)
})
