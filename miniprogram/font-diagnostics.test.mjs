import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

function diagnosticSandbox({ broken = false, late = false } = {}) {
  const requests = [], registered = new Set(), logs = [], pending = []
  let cancelled = false
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: {
    setTimeout(callback) { pending.push(callback); queueMicrotask(() => { const at = pending.indexOf(callback); if (at >= 0) { pending.splice(at, 1); callback() } }); return callback },
    clearTimeout(callback) { const at = pending.indexOf(callback); if (at >= 0) pending.splice(at, 1) },
    wx: {
      getAppBaseInfo: () => ({ SDKVersion: '3.18.2', version: '8.0.80' }),
      getDeviceInfo: () => ({ platform: 'android', model: 'fixture', deviceId: 'must-not-log' }),
      base64ToArrayBuffer: value => Uint8Array.from(Buffer.from(value, 'base64')).buffer,
      loadFontFace(options) {
        requests.push(options)
        registered.add(options.family)
        if (late) queueMicrotask(() => options.fail({ errMsg: 'delayed native error', errno: 9 }))
        else { options.success({ status: 'loaded', errMsg: 'ok' }); options.complete?.({ status: 'loaded' }) }
      },
    },
  } })
  const context = {
    font: '', save() {}, restore() {}, clearRect() {}, fillText() {},
    measureText(text) {
      const family = this.font.match(/"([^"]+)"/)?.[1]
      return !broken && registered.has(family) && !family.includes('Latin') ? testTextMetrics(text, '100px Bravura') : { width: 60 }
    },
    getImageData() { return { data: new Uint8ClampedArray(180 * 220 * 4) } },
  }
  const canvas = { width: 1, height: 1, getContext: () => context }
  const observer = { log: line => logs.push(line), cancelled: () => cancelled }
  return { sandbox, requests, logs, canvas, observer, cancel() { cancelled = true } }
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

test('standalone diagnostics record bytes, callbacks, font order, measurements and pixel evidence without engraving', async () => {
  const state = diagnosticSandbox({ broken: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.canvas, state.observer)
  const report = state.logs.join('\n')
  assert.equal(state.requests[0].family, 'Bravura', 'only Bravura is registered in the first experiment')
  assert.equal(state.requests[0].desc, undefined)
  assert.equal(state.requests[0].scopes.join(','), 'native')
  assert.deepEqual(state.requests.slice(3).map(request => request.family), ['M3NLatinFirst', 'M3NMusicSecond', 'M3NMusicFirst', 'M3NLatinSecond'])
  assert.match(report, /"matchesBuild":true/)
  assert.match(report, /"signature":\[0,1,0,0\]/)
  assert.match(report, /"values":\[60,60\]/)
  assert.match(report, /"expectedMusic":\[67.1,42.2\]/)
  assert.match(report, /success.*"status":"loaded"/)
  assert.match(report, /complete/)
  assert.match(report, /回调后100ms/)
  assert.match(report, /回调后600ms/)
  assert.match(report, /实绘像素.*"ink":0/)
  assert.match(report, /S6 重置画布后/)
  assert.ok(!report.includes('must-not-log'))
  assert.ok(!report.includes('AAEAAA'), 'base64 payload must not flood the report')
  assert.ok(report.length < 30000, 'the complete report must remain practical to copy')
  assert.ok(state.requests.every(request => request.source.startsWith('url("data:')))
  assert.ok(!state.sandbox.loaded.some(path => /\/(rendering|score|library)\.js$/.test(path)))
})

test('diagnostics handle late callbacks and cancellation without adding steps after leaving the page', async () => {
  const state = diagnosticSandbox({ late: true })
  const promise = state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.canvas, state.observer)
  state.cancel()
  const count = state.logs.length
  await assert.rejects(promise, /诊断已取消/)
  assert.equal(state.logs.length, count)
  assert.equal(state.requests.length, 1)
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
