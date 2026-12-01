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

it('ignores programmatic scroll and control input, detaches on wheel, and resumes at the highlighted measure', () => {
  act(() => root.render(createElement(Follow, {})))
  act(() => window.dispatchEvent(new Event('scroll')))
  act(() => host.querySelector('input')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true })))
  expect(playback.detached).toBe(false)
  act(() => host.querySelector('section')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true })))
  expect(playback.detached).toBe(true)
  expect(playback.followingRef.current).toBe(false)
  act(() => playback.resumeFollow())
  expect(playback.detached).toBe(false)
  expect(follow).toHaveBeenCalledWith(host.querySelector('g'))
  act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true })))
  expect(playback.detached).toBe(true)
  act(() => root.render(createElement(Follow, { scoreId: 'another-synthetic' })))
  expect(playback.detached).toBe(false)
})

it('detaches on a touch drag but leaves taps and paused reading alone', () => {
  act(() => root.render(createElement(Follow, {})))
  const touch = (type: string, y: number) => {
    const event = new Event(type, { bubbles: true })
    Object.defineProperty(event, 'touches', { value: [{ clientX: 100, clientY: y }] })
    act(() => host.querySelector('svg')!.dispatchEvent(event))
  }
  touch('touchstart', 100); touch('touchmove', 102)
  expect(playback.detached).toBe(false)
  touch('touchmove', 150)
  expect(playback.detached).toBe(true)
  act(() => playback.resumeFollow())
  act(() => root.render(createElement(Follow, { playing: false })))
  touch('touchstart', 100); touch('touchmove', 200)
  expect(playback.detached).toBe(false)
})

it('offers return only after the playing position leaves view and hides it on scrolling back', () => {
  act(() => root.render(createElement(Follow, {})))
  const measure = host.querySelector('g')!
  let top = 100
  vi.spyOn(measure, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 120, 40))
  act(() => host.querySelector('section')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, bubbles: true })))
  expect(playback.detached).toBe(true)
  expect(playback.showResumeFollow).toBe(false)
  top = -100
  act(() => window.dispatchEvent(new Event('scroll')))
  expect(playback.showResumeFollow).toBe(true)
  top = 100
  act(() => host.querySelector('section')!.dispatchEvent(new Event('scroll', { bubbles: false })))
  expect(playback.showResumeFollow).toBe(false)
  expect(playback.followingRef.current).toBe(false)
  // Playback can move to another row even when the reader stops scrolling.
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
