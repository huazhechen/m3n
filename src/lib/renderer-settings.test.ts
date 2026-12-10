import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { COMPACT_LAYOUT_KEY, readCompactLayout, CONTINUOUS_READER_DISPLAY_MAXIMUM, continuousReaderLayout, scoreWidthMultiple, scoreWidthAtMultiple, clampPlaybackBpm, clampScoreWidth, stepScoreWidth, PLAYBACK_BPM_KEY, readPlaybackBpm, readNotationMode, writeNotationMode, writeRendererSetting } from './renderer-settings'

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

test('compact reading defaults off and persists an explicit choice', () => {
  expect(readCompactLayout()).toBe(false)
  writeRendererSetting(COMPACT_LAYOUT_KEY, 1)
  expect(readCompactLayout()).toBe(true)
  writeRendererSetting(COMPACT_LAYOUT_KEY, 0)
  expect(readCompactLayout()).toBe(false)
  localStorage.setItem(COMPACT_LAYOUT_KEY, 'invalid')
  expect(readCompactLayout()).toBe(false)
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('unavailable') }, setItem: () => { throw new Error('unavailable') } })
  expect(readCompactLayout()).toBe(false)
  expect(() => writeRendererSetting(COMPACT_LAYOUT_KEY, 1)).not.toThrow()
})

test('manual widths use 10–50 multiples, independently from automatic search', () => {
  expect(CONTINUOUS_READER_DISPLAY_MAXIMUM).toBe(720)
  expect(continuousReaderLayout(false)).toEqual({ width: 600, displayMaximum: 720 })
  expect(continuousReaderLayout(true)).toEqual({ width: 640, displayMaximum: 720 })
  expect(stepScoreWidth(610, -1)).toBe(606)
  expect(stepScoreWidth(610, 1)).toBe(612)
  expect(stepScoreWidth(600, -1)).toBe(594)
  expect(stepScoreWidth(600, 1)).toBe(606)
  expect(stepScoreWidth(240, -1)).toBe(240)
  expect(stepScoreWidth(1200, 1)).toBe(1200)
  expect(clampScoreWidth(2560)).toBe(1200)
  expect(clampScoreWidth(200)).toBe(240)
  expect(clampScoreWidth(610)).toBe(612)
  expect(clampScoreWidth(NaN)).toBe(720)
  for (let multiple = 10; multiple <= 50; multiple += .25) {
    const width = 24 * multiple
    expect(scoreWidthAtMultiple(multiple)).toBe(width)
    expect(scoreWidthMultiple(width)).toBe(multiple)
  }
})

test('BPM settings use a new key and never reinterpret stored speed percentages', () => {
  localStorage.setItem('m3n:playback-speed', '75')
  expect(readPlaybackBpm()).toBeNull()
  localStorage.setItem(PLAYBACK_BPM_KEY, '137')
  expect(readPlaybackBpm()).toBe(137)
})

test('BPM settings accept the full range and reject invalid stored values', () => {
  for (const value of [10, 137, 240, 300, 360]) {
    localStorage.setItem(PLAYBACK_BPM_KEY, String(value))
    expect(readPlaybackBpm()).toBe(value)
  }
  for (const value of ['', 'bad', 'NaN', '0']) {
    localStorage.setItem(PLAYBACK_BPM_KEY, value)
    expect(readPlaybackBpm()).toBeNull()
  }
  expect(clampPlaybackBpm(1)).toBe(10)
  expect(clampPlaybackBpm(999)).toBe(360)
})


test('notation selection reads the three notation preferences and defaults invalid values', () => {
  expect(readNotationMode()).toBe('staff')
  for (const mode of ['staff', 'movable', 'fixed'] as const) {
    writeNotationMode(mode)
    expect(readNotationMode()).toBe(mode)
  }
  localStorage.setItem('m3n:notation-mode', 'invalid')
  expect(readNotationMode()).toBe('staff')
})

test('notation selection remains available without local storage', () => {
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('unavailable') }, setItem: () => { throw new Error('unavailable') } })
  expect(readNotationMode()).toBe('staff')
  expect(() => writeNotationMode('staff')).not.toThrow()
})
