import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

function diagnosticSandbox({ api = 'none', invalidReturn = false, corrupt = false } = {}) {
  const requests = [], logs = [], acquired = [], invocations = [], files = new Map(), globalFonts = new Set()
  let cancelled = false
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: {
    setTimeout: callback => setTimeout(callback, 0), clearTimeout,
    wx: {
      getAppBaseInfo: () => ({ SDKVersion: '3.18.2', version: '8.0.80' }),
      getDeviceInfo: () => ({ platform: 'android', model: 'fixture', deviceId: 'must-not-log' }),
      getWindowInfo: () => ({ pixelRatio: 2 }),
      loadFontFace(options) { requests.push(options); options.success({ status: 'loaded' }) },
      canIUse: () => false, // Property availability, not canIUse alone, controls probing.
      env: { USER_DATA_PATH: 'wxfile://usr' },
      getFileSystemManager: () => ({
        writeFileSync(path, value, encoding) { assert.equal(encoding, 'base64'); files.set(path, Buffer.from(value, encoding)) },
        readFileSync(path) { return Uint8Array.from(corrupt ? [0] : files.get(path)).buffer },
      }),
    },
  } })
  if (api === 'global') sandbox.context.wx.loadFont = path => {
    assert.equal(acquired.length, 2)
    assert.ok(files.has(path))
    invocations.push('global'); globalFonts.add('NativeReturnedMusic')
    return invalidReturn ? null : 'NativeReturnedMusic'
  }
  const acquire = async kind => {
    acquired.push(kind)
    const localFonts = new Set()
    const context = {
      font: '', scale() {}, clearRect() {}, fillText() {},
      measureText(text) {
        const family = this.font.match(/"([^"\\]+)"/)?.[1]
        return localFonts.has(family) || globalFonts.has(family) ? testTextMetrics(text, '100px Bravura') : { width: 60 }
      },
      getImageData() { return { data: new Uint8ClampedArray(4) } },
    }
    const canvas = { width: 1, height: 1, getContext: () => context }
    if (api === 'canvas') canvas.loadFont = path => {
      assert.ok(canvas.width > 1 && canvas.height > 1, 'set backing dimensions before registration')
      assert.equal(acquired.length, 2)
      assert.ok(files.has(path))
      invocations.push(kind); localFonts.add('NativeReturnedMusic')
      return invalidReturn ? null : 'NativeReturnedMusic'
    }
    return canvas
  }
  const observer = { log: line => logs.push(line), cancelled: () => cancelled }
  return { sandbox, requests, logs, acquire, acquired, files, invocations, observer, cancel() { cancelled = true } }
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

test('absent direct-font APIs produce a short capability report without file writes or loadFontFace', async () => {
  const state = diagnosticSandbox()
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  const report = state.logs.join('\n')
  assert.deepEqual(state.acquired, ['page', 'component'])
  assert.equal(state.requests.length, 0)
  assert.equal(state.files.size, 0)
  assert.match(report, /"canvas.loadFont":"undefined"/)
  assert.match(report, /"wx.loadFont":"undefined"/)
  assert.match(report, /此设备未暴露/)
  assert.ok(!report.includes('must-not-log') && !report.includes('AAEAAA'))
  assert.ok(report.length < 1500)
  assert.ok(!state.sandbox.loaded.some(path => /\/(rendering|score|library|fonts)\.js$/.test(path)))
})

for (const api of ['canvas', 'global']) {
  test(`${api} direct font registration uses verified local bytes and the returned family`, async () => {
    const state = diagnosticSandbox({ api })
    await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
    const report = state.logs.join('\n')
    assert.equal(state.requests.length, 0, 'do not repeat loadFontFace')
    assert.equal(state.files.size, 1)
    assert.deepEqual([...state.files.values()][0], readFileSync(new URL('./fixtures/M3NProbeTiny.ttf', import.meta.url)))
    assert.match(report, /"bytesMatch":true/)
    assert.match(report, /"family":"NativeReturnedMusic"/)
    assert.match(report, /"widths":\[67.1,42.2\]/)
    assert.match(report, /"widthPass":true/)
    assert.match(report, /停止后续候选/)
    assert.equal(state.invocations.length, 1, 'stop at first success rather than credit cached fonts to later APIs')
  })
}

test('null direct-font return is never replaced with a guessed family', async () => {
  const state = diagnosticSandbox({ api: 'canvas', invalidReturn: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.equal(state.invocations.length, 2)
  assert.match(state.logs.join('\n'), /"family":null/)
  assert.ok(!state.logs.some(line => line.includes('"widthPass":true')))
  assert.match(state.logs.at(-1), /均未取得预期字宽/)
})

test('corrupt local bytes stop before invoking a native font method', async () => {
  const state = diagnosticSandbox({ api: 'canvas', corrupt: true })
  await state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  assert.equal(state.invocations.length, 0)
  assert.match(state.logs.at(-1), /文件读回校验失败/)
})

test('diagnostics stop before file writes and registration after cancellation', async () => {
  const state = diagnosticSandbox({ api: 'canvas' })
  const promise = state.sandbox.load('pages/reader/font-diagnostics.js').runFontDiagnostics(state.acquire, state.observer)
  state.cancel()
  const count = state.logs.length
  await assert.rejects(promise, /诊断已取消/)
  assert.equal(state.logs.length, count)
  assert.equal(state.invocations.length, 0)
  assert.equal(state.files.size, 0)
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
