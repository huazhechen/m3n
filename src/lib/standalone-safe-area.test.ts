// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { initializeStandaloneSafeArea } from './standalone-safe-area'

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-android-qq-webview')
  document.documentElement.removeAttribute('data-ios-standalone')
})

it.each([
  ['Android MQQBrowser/6.2 QQ/9.3', true],
  ['Android MQQBrowser/15.0', false],
  ['Android MicroMessenger/8.0', false],
  ['iPhone QQ/9.3', false],
])('recognizes the Android QQ host independently of other browser tokens (%s)', (userAgent, expected) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  initializeStandaloneSafeArea()
  expect(document.documentElement.hasAttribute('data-android-qq-webview')).toBe(expected)
})

it.each([
  ['Macintosh', 5, true, false, true],
  ['Macintosh', 5, false, true, true],
  ['Macintosh', 5, false, false, false],
  ['Macintosh', 0, false, true, false],
  ['Android', 5, true, true, false],
  ['iPad', 0, false, true, true],
] as const)('scopes home-screen mode to iOS (%s, touch=%i, legacy=%s, media=%s)', (userAgent, maxTouchPoints, standalone, matches, expected) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints, standalone })
  vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {} }))
  initializeStandaloneSafeArea()
  expect(document.documentElement.hasAttribute('data-ios-standalone')).toBe(expected)
})

it.each([true, false])('updates home-screen state through native and legacy media listeners (modern=%s)', modern => {
  let change: (() => void) | undefined
  const media = { matches: false, [modern ? 'addEventListener' : 'addListener']: (...args: unknown[]) => { change = args.at(-1) as () => void } }
  vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 1 })
  vi.stubGlobal('matchMedia', () => media)
  initializeStandaloneSafeArea()
  expect(change).toBeTypeOf('function')
  for (const value of [true, false]) {
    media.matches = value
    change!()
    expect(document.documentElement.hasAttribute('data-ios-standalone')).toBe(value)
  }
})
