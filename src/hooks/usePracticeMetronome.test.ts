// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { scorePlaybackCoordinator } from '@m3n/score-renderer/view'
import { usePracticeMetronome } from './usePracticeMetronome'
import { PRACTICE_TIME_KEY } from '../lib/practice-time'

const controls = vi.hoisted(() => ({ nextStart: undefined as (() => Promise<void>) | undefined }))
const engines = vi.hoisted(() => [] as { elapsedSeconds: number; running: boolean; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> }[])
vi.mock('../lib/practice-metronome', () => ({ PracticeMetronome: class {
  elapsedSeconds = 0
  running = true
  start = vi.fn(async () => { await controls.nextStart?.() })
  stop = vi.fn(() => { this.running = false })
  update = vi.fn()
  constructor() { engines.push(this) }
} }))
let state: ReturnType<typeof usePracticeMetronome>, host: HTMLDivElement, root: Root
function Harness() { state = usePracticeMetronome(); return null }
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } })
  controls.nextStart = undefined
  engines.length = 0
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  act(() => root.render(createElement(Harness)))
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('uses audio elapsed time, preserves the record across settings changes and stops counting when paused', async () => {
  await act(async () => { await state.start() })
  engines[0]!.elapsedSeconds = 1
  act(() => vi.advanceTimersByTime(1000))
  engines[0]!.elapsedSeconds = 2
  act(() => vi.advanceTimersByTime(1000))
  expect(Object.values(state.days).reduce((a, b) => a + b, 0)).toBe(2000)
  act(() => state.setBpm(96))
  expect(engines[0]!.update).toHaveBeenLastCalledWith(expect.objectContaining({ bpm: 96 }))
  act(() => state.stop())
  act(() => vi.advanceTimersByTime(5000))
  expect(Object.values(state.days).reduce((a, b) => a + b, 0)).toBe(2000)
  expect(localStorage.getItem(PRACTICE_TIME_KEY)).not.toBeNull()
})

it('does not stop a backend before it can handle the background visibility event', async () => {
  await act(async () => { await state.start() })
  engines[0]!.running = false
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(engines[0]!.stop).not.toHaveBeenCalled()
  engines[0]!.running = true
  act(() => vi.advanceTimersByTime(1000))
  expect(state.running).toBe(true)
})

it('discards a pending metronome start when score playback claims audio', async () => {
  let finish!: () => void
  controls.nextStart = () => new Promise<void>(resolve => { finish = resolve })
  let starting!: Promise<boolean | undefined>
  act(() => { starting = state.start() })
  expect(state.starting).toBe(true)
  const scorePlayback = { stop: vi.fn() }
  act(() => scorePlaybackCoordinator.claim(scorePlayback))
  await act(async () => { finish(); await starting })
  expect(state.running).toBe(false)
  expect(engines[0]!.stop).toHaveBeenCalled()
  controls.nextStart = undefined
  await act(async () => { await state.start() })
  expect(scorePlayback.stop).toHaveBeenCalledOnce()
  expect(state.running).toBe(true)
})
