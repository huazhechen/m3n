// @vitest-environment jsdom
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useImmersiveTransport } from './useImmersiveTransport'
import { usePlaybackFollow } from './usePlaybackFollow'
import { useScreenWakeLock } from './useScreenWakeLock'

const follow = vi.hoisted(() => vi.fn())
vi.mock('../lib/score-playback-follow', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/score-playback-follow')>(), followPlayingMeasure: follow,
}))
let root: Root, host: HTMLDivElement
let transport: ReturnType<typeof useImmersiveTransport>
let playback: ReturnType<typeof usePlaybackFollow>
let wake: ReturnType<typeof useScreenWakeLock>
function Transport({ immersive = true, reveal = 0, settings = false }) {
  transport = useImmersiveTransport(immersive, reveal, settings)
  return null
}
function Follow({ playing = true, scoreId = 'synthetic' }) {
  const ref = useRef<HTMLDivElement>(null)
  playback = usePlaybackFollow(ref, playing, scoreId)
  return createElement('main', {}, createElement('section', {}, createElement('div', { ref }, createElement('svg', {}, createElement('g', { className: 'is-playing-measure' })))), createElement('input'))
}
function Wake({ enabled = true }) { wake = useScreenWakeLock(enabled); return null }
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  follow.mockClear()
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('reveals immersive transport on tap and waits for gestures and settings before hiding', () => {
  vi.useFakeTimers()
  act(() => root.render(createElement(Transport, {})))
  expect(transport.visible).toBe(false)
  act(() => root.render(createElement(Transport, { reveal: 1 })))
  expect(transport.visible).toBe(true)
  act(() => vi.advanceTimersByTime(3000))
  act(() => transport.hold())
  act(() => vi.advanceTimersByTime(5000))
  expect(transport.visible).toBe(true)
  act(() => transport.release())
  act(() => root.render(createElement(Transport, { reveal: 1, settings: true })))
  act(() => vi.advanceTimersByTime(5000))
  expect(transport.visible).toBe(true)
  act(() => root.render(createElement(Transport, { reveal: 1 })))
  act(() => vi.advanceTimersByTime(3500))
  expect(transport.visible).toBe(false)
  act(() => root.render(createElement(Transport, { reveal: 2 })))
  expect(transport.visible).toBe(true)
  act(() => root.render(createElement(Transport, { immersive: false, reveal: 2 })))
  act(() => root.render(createElement(Transport, { immersive: true, reveal: 2 })))
  expect(transport.visible).toBe(false)
})

function readingRows() {
  act(() => root.render(createElement(Follow, {})))
  const svg = host.querySelector('svg')!
  svg.innerHTML = Array.from({ length: 4 }, () => '<g class="system"><g class="measure"></g><g class="measure"></g></g>').join('')
  const rows = [...svg.querySelectorAll('g.system')]
  const positions = [100, 900, 1000, 1100]
  rows.forEach((row, i) => vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, positions[i], 200, 50)))
  const measure = (index: number) => rows[index]!.querySelector<SVGGElement>('g.measure')!
  return { rows, positions, measure }
}

it('scrolls on visible-to-offscreen row transitions, independently of wheel gestures', () => {
  const { rows, positions, measure } = readingRows()
  act(() => playback.advancePlayback(measure(0), true))
  expect(follow).not.toHaveBeenCalled()
  act(() => host.querySelector('section')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, bubbles: true })))
  // No scrolling within the same row, even if a gesture clipped the active note.
  act(() => playback.advancePlayback(rows[0]!.lastElementChild as SVGGElement, true))
  expect(follow).not.toHaveBeenCalled()
  act(() => playback.advancePlayback(measure(1), true))
  expect(follow).toHaveBeenCalledExactlyOnceWith(measure(1))
  positions[1] = 200
  act(() => playback.advancePlayback(measure(2), true))
  expect(follow).toHaveBeenCalledTimes(2)
})

it('leaves an offscreen current row alone and resumes automatically after playback enters the viewport', () => {
  const { positions, measure } = readingRows()
  act(() => playback.advancePlayback(measure(0), true))
  positions[0] = -100
  act(() => window.dispatchEvent(new Event('scroll')))
  act(() => playback.advancePlayback(measure(0), true))
  act(() => playback.advancePlayback(measure(1), true))
  expect(follow).not.toHaveBeenCalled()
  positions[2] = 200
  act(() => playback.advancePlayback(measure(2), true))
  expect(follow).not.toHaveBeenCalled()
  act(() => playback.advancePlayback(measure(3), true))
  expect(follow).toHaveBeenCalledExactlyOnceWith(measure(3))
})

it('does not scroll for paused selections, score changes or replaced layout rows', () => {
  const { rows, measure } = readingRows()
  act(() => playback.advancePlayback(measure(0), false))
  act(() => playback.advancePlayback(measure(1), false))
  expect(follow).not.toHaveBeenCalled()
  act(() => playback.advancePlayback(measure(0), true))
  rows[0]!.remove()
  act(() => playback.advancePlayback(measure(2), true))
  expect(follow).not.toHaveBeenCalled()
  act(() => root.render(createElement(Follow, { scoreId: 'another-synthetic' })))
  act(() => playback.advancePlayback(measure(3), true))
  expect(follow).not.toHaveBeenCalled()
})

it('offers return whenever the playing row leaves view and hides it on scrolling back or pausing', () => {
  act(() => root.render(createElement(Follow, {})))
  const measure = host.querySelector<SVGGElement>('g')!
  let top = 100
  vi.spyOn(measure, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 120, 40))
  act(() => playback.updateVisibility())
  expect(playback.showResumeFollow).toBe(false)
  top = -100
  act(() => window.dispatchEvent(new Event('scroll')))
  expect(playback.showResumeFollow).toBe(true)
  act(() => playback.resumeFollow())
  expect(follow).toHaveBeenCalledWith(measure)
  top = 100
  act(() => host.querySelector('section')!.dispatchEvent(new Event('scroll', { bubbles: false })))
  expect(playback.showResumeFollow).toBe(false)
  top = window.innerHeight + 20
  act(() => playback.updateVisibility())
  expect(playback.showResumeFollow).toBe(true)
  top = 100
  act(() => window.dispatchEvent(new Event('resize')))
  expect(playback.showResumeFollow).toBe(false)
  top = -100
  act(() => playback.updateVisibility())
  act(() => root.render(createElement(Follow, { playing: false })))
  expect(playback.showResumeFollow).toBe(false)
})

function lock() { return Object.assign(new EventTarget(), { release: vi.fn(async () => {}) }) }
it('releases a wake lock on hiding, reacquires on returning, and releases on leaving', async () => {
  const first = lock(), second = lock(), request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => root.render(createElement(Wake, {})))
  expect(wake.active).toBe(true)
  visibility.mockReturnValue('hidden')
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(first.release).toHaveBeenCalledOnce()
  expect(wake.active).toBe(false)
  visibility.mockReturnValue('visible')
  await act(async () => document.dispatchEvent(new Event('visibilitychange')))
  expect(request).toHaveBeenCalledTimes(2)
  expect(wake.active).toBe(true)
  await act(async () => root.render(createElement(Wake, { enabled: false })))
  expect(second.release).toHaveBeenCalledOnce()
})
it('releases late wake lock acquisition after leaving and tolerates unsupported browsers', async () => {
  const sentinel = lock()
  let resolve!: (value: typeof sentinel) => void
  vi.stubGlobal('navigator', { wakeLock: { request: () => new Promise(done => { resolve = done }) } })
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => root.render(createElement(Wake, {})))
  await act(async () => root.render(createElement(Wake, { enabled: false })))
  await act(async () => resolve(sentinel))
  expect(sentinel.release).toHaveBeenCalledOnce()
  expect(wake.active).toBe(false)
  vi.stubGlobal('navigator', {})
  await act(async () => root.render(createElement(Wake, {})))
  expect(wake.supported).toBe(false)
})
it('keeps reading usable when the system rejects wake lock, and retries on interaction', async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(lock())
  vi.stubGlobal('navigator', { wakeLock: { request } })
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => root.render(createElement(Wake, {})))
  expect(wake.active).toBe(false)
  await act(async () => document.dispatchEvent(new Event('pointerdown')))
  expect(wake.active).toBe(true)
})
