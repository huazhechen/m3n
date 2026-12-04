import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

function diagnosticSandbox({ accepts = () => false, late = false } = {}) {
  const requests = [], registered = new Set(), logs = [], pending = [], acquired = []
  let cancelled = false
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: {
    setTimeout(callback) { pending.push(callback); queueMicrotask(() => { const at = pending.indexOf(callback); if (at >= 0) { pending.splice(at, 1); callback() } }); return callback },
    clearTimeout(callback) { const at = pending.indexOf(callback); if (at >= 0) pending.splice(at, 1) },
    wx: {
      getAppBaseInfo: () => ({ SDKVersion: '3.18.2', version: '8.0.80' }),
      getDeviceInfo: () => ({ platform: 'android', model: 'fixture', deviceId: 'must-not-log' }),
      getWindowInfo: () => ({ pixelRatio: 2 }),
      base64ToArrayBuffer: value => Uint8Array.from(Buffer.from(value, 'base64')).buffer,
      loadFontFace(options) {
        requests.push(options)
        if (accepts(options)) registered.add(options.family)
        if (late) queueMicrotask(() => options.fail({ errMsg: 'delayed native error' }))
        else options.success({ status: 'loaded' })
      },
    },
  } })
  const acquire = async kind => {
    assert.equal(requests.length, 2, 'register both fonts before obtaining either canvas')
    acquired.push(kind)
    const context = {
      font: '', scale() {}, translate() {}, clearRect() {}, fillText() {},
      measureText(text) {
        const family = this.font.split(' ').at(-1)
        return registered.has(family) ? testTextMetrics(text, '100px Bravura') : { width: 60 }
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

test('four focused comparisons use offline full/subset fonts, both contexts, and actual evidence', async () => {
  const state = diagnosticSandbox()
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  const report = state.logs.join('\n')
  assert.deepEqual(state.acquired, ['page', 'component'])
  assert.equal(state.requests.length, 2)
  assert.equal(state.requests[0].family, 'Bravura')
  assert.equal(state.requests[1].family, 'M3NProbeTiny')
  for (const request of state.requests) {
    assert.equal(request.scopes.join(','), 'native')
    assert.equal(request.global, undefined)
    assert.ok(request.source.startsWith('data:font/ttf;charset=utf-8;base64,'))
  }
  const bytes = request => Buffer.from(request.source.split(',')[1], 'base64')
  assert.deepEqual(bytes(state.requests[1]), readFileSync(new URL('./fixtures/M3NProbeTiny.ttf', import.meta.url)))
  assert.ok(bytes(state.requests[1]).length < 2048)
  assert.equal(state.logs.filter(line => line.includes('"bytesMatch":true')).length, 2)
  assert.equal(state.logs.filter(line => line.includes('"widthPass":false')).length, 4)
  assert.match(report, /"widths":\[60,60\]/)
  assert.match(report, /"expected":\[67.1,42.2\]/)
  assert.match(report, /"sameFallbackPixels":true/)
  assert.ok(!report.includes('must-not-log') && !report.includes('AAEAAA'))
  assert.ok(report.length < 4000, 'keep the report short enough to copy')
  assert.ok(!state.sandbox.loaded.some(path => /\/(rendering|score|library)\.js$/.test(path)))
})

for (const family of ['Bravura', 'M3NProbeTiny']) {
  test(`diagnostic records only the actually measured success for ${family}`, async () => {
    const state = diagnosticSandbox({ accepts: options => options.family === family })
    await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
    const results = state.logs.filter(line => line.includes('"widthPass":'))
    assert.equal(results.length, 4)
    assert.equal(results.filter(line => line.includes('"widthPass":true')).length, 2)
    for (const line of results.filter(line => line.includes('"widthPass":true'))) {
      assert.ok(line.includes('400 100px ' + family))
    }
  })
}

test('diagnostics stop registration and canvas acquisition after cancellation', async () => {
  const state = diagnosticSandbox({ late: true })
  const promise = state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  state.cancel()
  const count = state.logs.length
  await assert.rejects(promise, /诊断已取消/)
  assert.equal(state.logs.length, count)
  assert.equal(state.requests.length, 1)
  assert.equal(state.acquired.length, 0)
})

test('font metadata describes the exact TTFs shipped in the code package', () => {
  const state = diagnosticSandbox()
  const faces = state.sandbox.load('shared/fonts.js').miniFontSources()
  for (const face of faces) {
    const bytes = Buffer.from(face.data.slice(face.data.indexOf(',') + 1), 'base64')
    const file = face.family === 'Bravura' ? 'Bravura.ttf' : 'BarlowSemiCondensed-Medium.ttf'
    assert.deepEqual(bytes, readFileSync(new URL('../packages/numbered-notation/src/font-assets/' + file, import.meta.url)))
    assert.equal(face.metadata.bytes, bytes.length)
  }
})
