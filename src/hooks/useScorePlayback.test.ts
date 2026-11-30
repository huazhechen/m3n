// @vitest-environment jsdom
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseM3NDocument, type ScoreDocument } from '@m3n/notation'
import { useScorePlayback } from './useScorePlayback'

const mocks = vi.hoisted(() => ({ compile: vi.fn(), player: vi.fn() }))
vi.mock('@m3n/score-renderer/playback', () => ({ PlaybackScore: { create: mocks.compile } }))
vi.mock('@m3n/score-renderer/player', () => ({ SpessaPlayer: { create: mocks.player } }))
vi.mock('./usePlaybackTone', () => ({ usePlaybackTone: () => ['synth', vi.fn()] }))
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
const playback = () => ({ destroy: vi.fn(), midi: vi.fn(() => new ArrayBuffer(0)) })
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('AudioContext', class {
    state = 'suspended'
    resume = vi.fn(async () => { this.state = 'running' })
    close = vi.fn(async () => { this.state = 'closed'; contextClose() })
  })
  mocks.compile.mockReset(); mocks.player.mockReset(); contextClose.mockClear(); message.mockClear()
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
    setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn() }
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


it('shows remaining time before playback and updates it after seeking and changing speed', async () => {
  const document = parseM3NDocument('{4/4} {60qpm}\nN: 1 2 3 4 |')
  await act(async () => root.render(createElement(Harness, { score: document })))
  expect(state.remainingSeconds).toBeCloseTo(4)
  act(() => state.previewSeek(.25))
  expect(state.remainingSeconds).toBeCloseTo(3)
  act(() => state.changePlaybackBpm(120))
  expect(state.remainingSeconds).toBeCloseTo(1.5)
  act(() => state.previewSeek(1))
  expect(state.remainingSeconds).toBe(0)
  expect(mocks.compile).not.toHaveBeenCalled()
})

it('cancels a pending listen request when switching to practice and does not restart automatically', async () => {
  const document = score(), pending = deferred<ReturnType<typeof playback>>()
  const compiled = { ...playback(), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), pause: vi.fn(), play: vi.fn(), duration: 4, paused: true,
    setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn() }
  mocks.compile.mockReturnValue(pending.promise)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: document })))
  let request!: Promise<void>
  await act(async () => { request = state.togglePlayback() })
  await vi.waitFor(() => expect(mocks.compile).toHaveBeenCalledOnce())
  await act(async () => root.render(createElement(Harness, { score: document, enabled: false })))
  await act(async () => { pending.resolve(compiled); await request })
  expect(player.play).not.toHaveBeenCalled()
  expect(state.isPlayRequest).toBe(false)
  await act(async () => state.togglePlayback())
  expect(player.play).not.toHaveBeenCalled()
  await act(async () => root.render(createElement(Harness, { score: document, enabled: true })))
  expect(player.play).not.toHaveBeenCalled()
})

it('pauses active listening and preserves progress when practice mode is selected', async () => {
  const document = score()
  const compiled = { ...playback(), elementsAtTime: () => [] }
  const player = { destroy: vi.fn(), pause: vi.fn(() => { player.paused = true }),
    play: vi.fn(async () => { player.paused = false }), duration: 4, paused: true,
    setTone: vi.fn(), setTranspose: vi.fn(), setTempo: vi.fn(), setMetronomeEnabled: vi.fn() }
  mocks.compile.mockResolvedValue(compiled)
  mocks.player.mockResolvedValue(player)
  await act(async () => root.render(createElement(Harness, { score: document })))
  await act(async () => state.togglePlayback())
  expect(state.isPlaying).toBe(true)
  act(() => state.previewSeek(.375))
  await act(async () => root.render(createElement(Harness, { score: document, enabled: false })))
  expect(player.pause).toHaveBeenCalledOnce()
  expect(state.isPlaying).toBe(false)
  expect(state.playbackProgress).toBe(.375)
  await act(async () => root.render(createElement(Harness, { score: document, enabled: true })))
  expect(player.play).toHaveBeenCalledOnce()
  expect(state.playbackProgress).toBe(.375)
})

it('includes section repeats and written tempo changes in the initial remaining time', async () => {
  const document = parseM3NDocument('{3/4}{120qpm}{order=A,B,A}\n===A\nN: 1 2 3 ||\n===B\nN: {2/4}{60qpm}4 5 |||')
  await act(async () => root.render(createElement(Harness, { score: document })))
  // A is 1.5 seconds, B is 2 seconds, then A repeats for another 1.5 seconds.
  expect(state.remainingSeconds).toBeCloseTo(5)
  act(() => state.changePlaybackBpm(60))
  expect(state.remainingSeconds).toBeCloseTo(10)
})
