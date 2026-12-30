// @vitest-environment jsdom
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseM3NDocument, type ScoreDocument } from '@m3n/notation'
import { loadSampledTone, type PlaybackTone } from '@m3n/score-renderer/tones'
import { scorePlaybackCoordinator } from '@m3n/score-renderer/view'
import { useScorePlayback } from './useScorePlayback'

const mocks = vi.hoisted(() => ({ compile: vi.fn(), player: vi.fn(), tone: 'synth' as PlaybackTone }))
vi.mock('@m3n/score-renderer/playback', () => ({ PlaybackScore: { create: mocks.compile } }))
vi.mock('@m3n/score-renderer/player', () => ({ SpessaPlayer: { create: mocks.player } }))
vi.mock('./usePlaybackTone', () => ({ usePlaybackTone: () => [mocks.tone, vi.fn()] }))
vi.mock('@m3n/score-renderer/tones', () => ({ subscribeToneLoadProgress: () => () => {}, loadSampledTone: vi.fn(), cancelToneLoad: vi.fn() }))

let state: ReturnType<typeof useScorePlayback>
let root: Root, host: HTMLDivElement
const contextClose = vi.fn(), message = vi.fn()
function Harness({ score, enabled = true }: { score: ScoreDocument; enabled?: boolean }) {
  const paperRef = useRef<HTMLDivElement>(null)
  state = useScorePlayback({ enabled, paperRef, scoreDocument: score, compact: false, playbackOnly: false,
    isSourceUpdating: false, fitPagedToViewport: false, sourceMap: [], setMessage: message })
  return createElement('div', { ref: paperRef })
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
const score = () => parseM3NDocument('{4/4}\nN: 1 2 3 4 |')
const playback = () => ({ melodyAtTime: () => undefined, destroy: vi.fn(), midi: vi.fn(() => new ArrayBuffer(0)) })
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('AudioContext', class {
    state = 'suspended'
    resume = vi.fn(async () => { this.state = 'running' })
    close = vi.fn(async () => { this.state = 'closed'; contextClose() })
  })
  mocks.tone = 'synth'; vi.mocked(loadSampledTone).mockReset(); mocks.compile.mockReset(); mocks.player.mockReset(); contextClose.mockClear(); message.mockClear()
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

it('discards a score compiled after switching documents without starting a player', async () => {
  const old = playback(), pending = deferred<typeof old>()
  mocks.compile.mockReturnValue(pending.promise)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  let request!: Promise<void>
  await act(async () => { request = state.togglePlayback() })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => root.render(createElement(Harness, { score: score() })))
  await act(async () => { pending.resolve(old); await request })
  expect(old.destroy).toHaveBeenCalledOnce()
  expect(mocks.player).not.toHaveBeenCalled()
  expect(contextClose).toHaveBeenCalledOnce()
  expect(state.isPlaying).toBe(false)
  expect(state.isPlayRequest).toBe(false)
  expect(state.toneError).toBe('')
})

it('destroys a player that finishes initializing after unmount', async () => {
  const compiled = playback(), latePlayer = { destroy: vi.fn() }, pending = deferred<typeof latePlayer>()
  mocks.compile.mockResolvedValue(compiled)
  mocks.player.mockReturnValue(pending.promise)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  let request!: Promise<void>
  await act(async () => { request = state.togglePlayback() })
  await vi.waitFor(() => expect(mocks.player).toHaveBeenCalledOnce())
  // Replacing the harness unmounts the hook while keeping test root cleanup valid.
  await act(async () => root.render(createElement('div')))
  await act(async () => { pending.resolve(latePlayer); await request })
  expect(latePlayer.destroy).toHaveBeenCalledOnce()
  expect(compiled.destroy).toHaveBeenCalledOnce()
  expect(contextClose).toHaveBeenCalledOnce()
  expect(message).not.toHaveBeenCalled()
})

it.each(['drag', 'measure'] as const)('ignores a late %s initialization failure after switching documents', async mode => {
  const pending = deferred<ReturnType<typeof playback>>()
  mocks.compile.mockReturnValue(pending.promise)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  act(() => { if (mode === 'drag') state.beginSeek(); else state.seekToMeasure('note') })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => root.render(createElement(Harness, { score: score() })))
  await act(async () => { pending.reject(new Error('Old document failed')) })
  expect(message).not.toHaveBeenCalled()
  expect(state.playbackProgress).toBe(0)
})

it.each(['drag', 'measure'] as const)('ignores a late %s initialization failure after unmount', async mode => {
  const pending = deferred<ReturnType<typeof playback>>()
  mocks.compile.mockReturnValue(pending.promise)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  act(() => { if (mode === 'drag') state.beginSeek(); else state.seekToMeasure('note') })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => root.render(createElement('div')))
  await act(async () => { pending.reject(new Error('Unmounted document failed')) })
  expect(message).not.toHaveBeenCalled()
})

it('uses only the latest measure click while the player is initializing', async () => {
  const pending = deferred<ReturnType<typeof playback>>()
  const compiled = { ...playback(), timeForElement: vi.fn(() => 1000), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), seek: vi.fn(), duration: 4, paused: true,
    setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
  mocks.compile.mockReturnValue(pending.promise)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  act(() => { state.seekToMeasure('first'); state.seekToMeasure('second') })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => { pending.resolve(compiled) })
  expect(compiled.timeForElement.mock.calls).toEqual([['second']])
  expect(player.seek).toHaveBeenCalledOnce()
  expect(message).not.toHaveBeenCalled()
})

it('allows a fresh drag after switching documents during initialization', async () => {
  const old = deferred<ReturnType<typeof playback>>(), next = deferred<ReturnType<typeof playback>>()
  mocks.compile.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise)
  await act(async () => root.render(createElement(Harness, { score: score() })))
  act(() => state.beginSeek())
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => root.render(createElement(Harness, { score: score() })))
  act(() => state.beginSeek())
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledTimes(2))
  await act(async () => { old.reject(new Error('Old drag failed')); next.reject(new Error('Current drag failed')) })
  expect(message.mock.calls).toEqual([['Current drag failed']])
})


it('cancels a pending playback request when the metronome claims audio', async () => {
  const document = score(), pending = deferred<ReturnType<typeof playback>>()
  const compiled = { ...playback(), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), pause: vi.fn(), play: vi.fn(), duration: 4, paused: true,
    setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
  mocks.compile.mockReturnValue(pending.promise)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: document })))
  let request!: Promise<void>
  await act(async () => { request = state.togglePlayback() })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  const metronome = { stop: vi.fn() }
  act(() => scorePlaybackCoordinator.claim(metronome))
  await act(async () => { pending.resolve(compiled); await request })
  expect(player.play).not.toHaveBeenCalled()
  expect(state.isPlayRequest).toBe(false)
  expect(metronome.stop).not.toHaveBeenCalled()
  scorePlaybackCoordinator.release(metronome)
})

it('pauses active playback and preserves progress when the metronome claims audio', async () => {
  const document = score()
  const compiled = { ...playback(), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), pause: vi.fn(() => { player.paused = true }),
    play: vi.fn(async () => { player.paused = false }), duration: 4, paused: true,
    setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
  mocks.compile.mockResolvedValue(compiled)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: document })))
  await act(async () => state.togglePlayback())
  expect(state.isPlaying).toBe(true)
  act(() => state.previewSeek(.375))
  const metronome = { stop: vi.fn() }
  act(() => scorePlaybackCoordinator.claim(metronome))
  expect(player.pause).toHaveBeenCalledOnce()
  expect(state.isPlaying).toBe(false)
  expect(state.playbackProgress).toBe(.375)
  await act(async () => state.togglePlayback())
  expect(metronome.stop).toHaveBeenCalledOnce()
  expect(player.play).toHaveBeenCalledTimes(2)
  expect(state.playbackProgress).toBe(.375)
})

it('changes and restores the active player tempo without recompiling or modifying the score', async () => {
  const document = parseM3NDocument('{6/8}{90qpm}\nN: 1_ 2_ 3_ 4_ 5_ 6_ |')
  const compiled = { ...playback(), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), pause: vi.fn(),
    play: vi.fn(async () => { player.paused = false }), duration: 4, paused: true,
    setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
  mocks.compile.mockResolvedValue(compiled)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: document })))
  await act(async () => state.togglePlayback())
  act(() => state.changePlaybackBpm(137))
  expect(state.playbackBpm).toBe(137)
  expect(player.setTempo).toHaveBeenLastCalledWith(137)
  expect(state.isPlaying).toBe(true)
  act(() => state.resetBpm())
  expect(state.playbackBpm).toBe(180)
  expect(player.setTempo).toHaveBeenLastCalledWith(180)
  expect(mocks.compile).toHaveBeenCalledOnce()
  expect(document.tempo).toBe(90)
})


it.each(['document', 'pause', 'cancel', 'disable'] as const)('discards both late tone success and failure after %s', async action => {
  for (const fails of [false, true]) {
    mocks.tone = 'synth'
    const document = score()
    const compiled = { ...playback(), elementsAtTime: () => [] }
    const player = { destroy: vi.fn(), pause: vi.fn(() => { player.paused = true }),
      play: vi.fn(async () => { player.paused = false }), duration: 4, paused: true,
      setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
    mocks.compile.mockResolvedValue(compiled)
    mocks.player.mockResolvedValue(player)
    await act(async () => root.render(createElement(Harness, { score: document })))
    await act(async () => state.togglePlayback())
    const pending = deferred<ArrayBuffer>()
    vi.mocked(loadSampledTone).mockReturnValue(pending.promise)
    mocks.tone = 'piano'
    await act(async () => root.render(createElement(Harness, { score: document })))
    expect(state.toneLoading).toBe(true)
    await act(async () => {
      if (action === 'document') root.render(createElement(Harness, { score: score() }))
      if (action === 'pause') state.pausePlayback()
      if (action === 'cancel') state.cancelTone()
      if (action === 'disable') root.render(createElement(Harness, { score: document, enabled: false }))
    })
    player.setTone.mockClear()
    await act(async () => {
      if (fails) pending.reject(new Error('Stale tone failure'))
      else pending.resolve(new ArrayBuffer(0))
    })
    expect(player.setTone).not.toHaveBeenCalled()
    expect(state.toneError).toBe('')
    expect(state.toneLoading).toBe(false)
    await act(async () => root.render(createElement('div')))
  }
})

it('starts and resets at the inferred tempo while allowing manual changes', async () => {
  const score = parseM3NDocument('{3/4}\nN: {expression="Allegretto"}1 2 3 |')
  await act(async () => root.render(createElement(Harness, { score })))
  expect(state.playbackBpm).toBe(112)
  act(() => state.changePlaybackBpm(90))
  expect(state.playbackBpm).toBe(90)
  act(() => state.resetBpm())
  expect(state.playbackBpm).toBe(112)
  expect(score.tempo).toBe(120)
})
