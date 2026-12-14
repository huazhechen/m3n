import { MIDIBuilder } from 'spessasynth_core'
import { afterEach, expect, it, vi } from 'vitest'
import { createNotePlayback, SpessaPlayer } from './spessa-player'

vi.mock('./playback-output.js', () => ({ createPlaybackOutput: () => ({ input: {}, setTone: mocks.outputTone }) }))
const mocks = vi.hoisted(() => ({
  noteOn: vi.fn(), noteOff: vi.fn(), addModifier: vi.fn(), deleteModifier: vi.fn(), destroy: vi.fn(),
  tune: vi.fn(), pause: vi.fn(), load: vi.fn(), close: vi.fn(async () => {}), generate: vi.fn(), outputTone: vi.fn(),
  manager: { priorityOrder: ['synth'], addSoundBank: vi.fn(async (_data: ArrayBuffer, id: string) => { mocks.manager.priorityOrder.push(id) }) },
}))
vi.mock('spessasynth_lib', () => ({
  WorkletSynthesizer: class {
    noteOn = mocks.noteOn
    noteOff = mocks.noteOff
    keyModifierManager = { addModifier: mocks.addModifier, deleteModifier: mocks.deleteModifier }
    soundBankManager = mocks.manager
    isReady = Promise.resolve()
    connect() {}
    destroy = mocks.destroy
    setSystemParameter = mocks.tune
  },
  Sequencer: class {
    ready: (() => void) | undefined
    eventHandler = {
      addEvent: (name: string, _id: string, callback: () => void) => { if (name === 'timeChange') this.ready = callback },
      removeEvent() {},
    }
    loadNewSongList = (...args: unknown[]) => { mocks.load(...args); void Promise.resolve().then(() => this.ready?.()) }
    pause = mocks.pause
    currentHighResolutionTime = 5
    paused = false
    duration = 20
  },
}))
vi.mock('./playback-tones.js', () => ({ loadSampledTone: mocks.generate }))
vi.mock('./synthetic-soundfont.js', () => ({ createSyntheticSoundFont: () => new ArrayBuffer(1) }))

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); mocks.manager.priorityOrder = ['synth'] })
async function player() {
  vi.stubGlobal('AudioContext', class {
    destination = {}; audioWorklet = { addModule: async () => {} }; close = mocks.close
  })
  const midi = new MIDIBuilder(); midi.noteOn(0, 0, 0, 60, 100); midi.noteOff(480, 0, 0, 60)
  const result = await SpessaPlayer.create(midi.writeMIDI(), { onEnded() {}, onTime() {} })
  mocks.manager.priorityOrder = ['synth']
  mocks.load.mockClear(); mocks.tune.mockClear()
  return result
}
it('live transpose changes sustained voice tuning without replacing or pausing the sequence', async () => {
  const instance = await player()
  instance.setTranspose(5); instance.setTranspose(-12)
  expect(mocks.tune.mock.calls).toEqual([['fineTune', 500], ['fineTune', -1200]])
  expect(instance.paused).toBe(false)
  expect(mocks.pause).not.toHaveBeenCalled(); expect(mocks.load).not.toHaveBeenCalled(); expect(mocks.close).not.toHaveBeenCalled()
})
it('keeps the current bank during a pending download and ignores a superseded tone', async () => {
  const instance = await player()
  let finish!: (data: ArrayBuffer) => void
  mocks.generate.mockReturnValueOnce(new Promise<ArrayBuffer>(resolve => { finish = resolve }))
  const pending = instance.setTone('piano')
  expect(mocks.manager.priorityOrder[0]).toBe('synth')
  expect(instance.paused).toBe(false)
  await instance.setTone('synth')
  const { createSyntheticSoundFont } = await vi.importActual<typeof import('./synthetic-soundfont.js')>('./synthetic-soundfont.js')
  finish(createSyntheticSoundFont()); await pending
  expect(mocks.manager.priorityOrder[0]).toBe('synth')
  expect(mocks.outputTone.mock.calls).toEqual([['synth']])
  await instance.setTone('piano')
  expect(mocks.manager.priorityOrder[0]).toBe('piano')
  expect(mocks.outputTone).toHaveBeenLastCalledWith('piano')
  expect(mocks.generate).toHaveBeenCalledTimes(1)
  expect(mocks.pause).not.toHaveBeenCalled(); expect(mocks.load).not.toHaveBeenCalled(); expect(mocks.close).not.toHaveBeenCalled()
})

it('switches expression on future melodic attacks without replacing the sequence or changing percussion', async () => {
  const instance = await player()
  instance.setDynamicsEnabled(false)
  expect(mocks.addModifier).toHaveBeenCalledTimes(256)
  expect(mocks.addModifier.mock.calls.every(([channel, , options]) => [0, 1].includes(channel) && options.velocity === 96)).toBe(true)
  instance.setDynamicsEnabled(false)
  expect(mocks.addModifier).toHaveBeenCalledTimes(256)
  instance.setDynamicsEnabled(true)
  expect(mocks.deleteModifier).toHaveBeenCalledTimes(256)
  expect(mocks.pause).not.toHaveBeenCalled()
  expect(mocks.load).not.toHaveBeenCalled()
  expect(mocks.close).not.toHaveBeenCalled()
})

it('releases the synth and audio context when initialization fails after allocation', async () => {
  const error = new Error('Sound bank unavailable')
  mocks.manager.addSoundBank.mockRejectedValueOnce(error)
  await expect(player()).rejects.toBe(error)
  expect(mocks.destroy).toHaveBeenCalledOnce()
  expect(mocks.close).toHaveBeenCalledOnce()
})

it('disposes once without closing an audio context that has already ended', async () => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const instance = await player()
  Object.assign(Reflect.get(instance, 'context'), { state: 'closed' })
  instance.destroy(); instance.destroy()
  expect(mocks.destroy).toHaveBeenCalledOnce()
  expect(mocks.close).not.toHaveBeenCalled()
})

it('sustains the bass across melody attacks and releases both voices on exit', async () => {
  const context = { audioWorklet: { addModule: async () => {} } } as unknown as AudioContext
  const notes = await createNotePlayback(context, 'synth')
  vi.useFakeTimers()
  try {
    notes.play(60, 84, 250, { pitch: 48, velocity: 106, durationMs: 1120 })
    vi.advanceTimersByTime(280)
    notes.play(64, 84, 250)
    vi.advanceTimersByTime(839)
    expect(mocks.noteOn.mock.calls).toEqual([[1, 48, 106], [0, 60, 84], [0, 64, 84]])
    expect(mocks.noteOff.mock.calls).toEqual([[0, 60], [0, 64]])
    vi.advanceTimersByTime(1)
    expect(mocks.noteOff).toHaveBeenLastCalledWith(1, 48)
    notes.play(65, 84, 250, { pitch: 53, velocity: 106, durationMs: 1120 })
    notes.destroy()
    expect(mocks.noteOff.mock.calls.slice(-2)).toEqual([[0, 65], [1, 53]])
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})
