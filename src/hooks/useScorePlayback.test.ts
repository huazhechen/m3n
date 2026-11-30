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
function Harness({ score }: { score: ScoreDocument }) {
  const paperRef = useRef<HTMLDivElement>(null)
  state = useScorePlayback({ paperRef, scoreDocument: score, compact: false, playbackOnly: false,
    isSourceUpdating: false, fitPagedToViewport: false, sourceMap: [], setMessage: message })
  return createElement('div', { ref: paperRef })
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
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
