import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

function diagnosticSandbox({ broken = false, fail = false, rounded = false } = {}) {
  const requests = [], logs = [], acquired = [], registered = new Set()
  let cancelled = false
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: {
    setTimeout: callback => setTimeout(callback, 0), clearTimeout,
    wx: {
      getAppBaseInfo: () => ({ SDKVersion: '3.18.2', version: '8.0.80' }),
      getDeviceInfo: () => ({ platform: 'android', model: 'fixture', deviceId: 'must-not-log' }),
      getWindowInfo: () => ({ pixelRatio: 2 }),
      downloadFile() { assert.fail('must not download fonts through downloadFile') },
      request() { assert.fail('must not request fonts through wx.request') },
      loadFontFace(options) {
        requests.push(options)
        if (fail) options.fail({ errMsg: 'loadFontFace:fail url not in domain list' })
        else { registered.add(options.family); options.success({ status: 'loaded' }) }
      },
    },
  } })
  const acquire = async kind => {
    assert.equal(requests.length, 2, 'wait for both registrations before creating contexts')
    acquired.push(kind)
    const context = {
      font: '', scale() {}, clearRect() {}, fillText() {},
      measureText(text) {
        const family = this.font.match(/"([^"\\]+)"/)?.[1]
        const metrics = !broken && registered.has(family) ? testTextMetrics(text, this.font) : { width: 60 }
        return { width: rounded ? Math.round(metrics.width) : metrics.width }
      },
      getImageData() { return { data: new Uint8ClampedArray(4) } },
    }
    return { width: 1, height: 1, getContext: () => context }
  }
  const observer = { log: line => logs.push(line), cancelled: () => cancelled }
  return { sandbox, requests, logs, acquire, acquired, observer, cancel() { cancelled = true } }
}

test('direct diagnostic startup leaves all font registration to the minimal experiment', () => {
  const state = diagnosticSandbox()
  const app = state.sandbox.definitions.app
  app.onLaunch({ path: 'pages/reader/font-diagnostic/index' })
  assert.equal(app.globalData.fontDiagnosticColdStart, true)
  assert.equal(state.requests.length, 0)
  assert.ok(!state.sandbox.loaded.some(path => path.endsWith('/shared/fonts.js')))
  app.onLaunch({ path: 'pages/library/index' })
  assert.equal(app.globalData.fontDiagnosticColdStart, false)
  assert.equal(state.requests.length, 2)
})

test('one-shot cold diagnostic launch skips app fonts and redirects the home page before catalog loading', () => {
  const sandbox = createSandbox()
  const app = sandbox.definitions.app
  sandbox.context.getApp = () => app
  sandbox.context.wx.redirectTo = ({ url }) => sandbox.destinations.push(url)
  sandbox.storage.set('m3n:font-diagnostic-next-launch', true)
  app.onLaunch({ path: 'pages/library/index' })
  assert.equal(app.globalData.fontDiagnosticColdStart, true)
  assert.equal(sandbox.storage.has('m3n:font-diagnostic-next-launch'), false)
  sandbox.page().onLoad()
  assert.equal(sandbox.destinations[0], '/pages/reader/font-diagnostic/index')
  assert.equal(app.globalData.fontDiagnosticPending, false)
  assert.ok(!sandbox.loaded.some(path => /\/shared\/(fonts|library)\.js$/.test(path)))
  app.onLaunch({ path: 'pages/library/index' })
  assert.equal(app.globalData.fontDiagnosticColdStart, false, 'cold diagnostics are not sticky across later launches')
})

test('HTTPS diagnostics register only first-party URLs directly and measure both native contexts', async () => {
  const state = diagnosticSandbox()
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.deepEqual(state.acquired, ['page', 'component'])
  assert.equal(state.requests.length, 2)
  for (const request of state.requests) {
    assert.match(request.source, /^url\("https:\/\/score\.cheesefans\.com\/fonts\/[A-Za-z-]+\.ttf\?v=[0-9a-f]+"\)$/)
    assert.equal(request.scopes.join(','), 'webview,native')
    assert.equal(request.global, undefined, 'register in the page under test')
  }
  assert.equal(state.logs.filter(line => line.includes('"musicPass":true')).length, 2)
  assert.match(state.logs.join('\n'), /"music":\[67.1,42.2\]/)
  assert.ok(!state.logs.join('\n').includes('must-not-log'))
  assert.ok(state.logs.join('\n').length < 4000)
  assert.ok(!state.sandbox.loaded.some(path => /\/(rendering|score|library)\.js$/.test(path)))
})

test('successful font callbacks never conceal native fallback', async () => {
  const state = diagnosticSandbox({ broken: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.equal(state.logs.filter(line => line.includes('"musicPass":false')).length, 2)
  assert.match(state.logs.join('\n'), /"status":"success"/)
  assert.match(state.logs.join('\n'), /"music":\[60,60\]/)
})

test('domain rejection remains visible and does not trigger an alternate transport', async () => {
  const state = diagnosticSandbox({ fail: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.equal(state.requests.length, 2)
  assert.match(state.logs.join('\n'), /url not in domain list/)
  assert.equal(state.logs.filter(line => line.includes('"musicPass":false')).length, 2)
})

test('leaving diagnostics cancels later registrations and all canvas work', async () => {
  const state = diagnosticSandbox()
  const promise = state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  state.cancel()
  const count = state.logs.length
  await assert.rejects(promise, /诊断已取消/)
  assert.equal(state.logs.length, count)
  assert.equal(state.requests.length, 1)
  assert.equal(state.acquired.length, 0)
})

test('first-party URLs and metadata identify the exact hosted TTF bytes', () => {
  const state = diagnosticSandbox()
  const faces = state.sandbox.load('shared/fonts.js').miniFontSources()
  for (const face of faces) {
    const file = face.family === 'Bravura' ? 'Bravura.ttf' : 'BarlowSemiCondensed-Medium.ttf'
    const bytes = readFileSync(new URL('../packages/numbered-notation/src/font-assets/' + file, import.meta.url))
    let hash = 2166136261
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
    assert.equal(face.metadata.fnv1a, hash.toString(16))
    assert.equal(face.url, 'https://score.cheesefans.com/fonts/' + file + '?v=' + hash.toString(16))
    assert.equal(face.data, undefined, 'no Data URL is retained in the runtime config')
    assert.equal(face.metadata.bytes, bytes.length)
  }
})

test('rounded native advances pass diagnostics and the shared validator rejects fallback or malformed measurements', async () => {
  const state = diagnosticSandbox({ rounded: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.equal(state.logs.filter(line => line.includes('"musicPass":true')).length, 2)
  assert.match(state.logs.join('\n'), /"music":\[67,42\]/)
  const { miniMusicWidthsMatch: matches } = state.sandbox.load('shared/fonts.js')
  for (const widths of [[60, 60], [100, 63.379], [NaN, 42], [67, Infinity], [67], [67, 42, 42], [67.7, 42.2]]) {
    assert.equal(matches(widths), false, String(widths))
  }
  assert.equal(matches([67.1, 42.2]), true)
  assert.equal(matches([67, 42]), true)
})
