import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

function loadRuntime(wx) {
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: { wx } })
  return { ...sandbox.load('shared/library.js'), ...sandbox.load('shared/score.js'), ...sandbox.load('pages/reader/rendering.js') }
}

test('bundled fonts are shared and delayed activation refreshes a Canvas cached fallback face', async () => {
  const requests = []
  let available = false
  const api = loadRuntime({
    getAppBaseInfo: () => ({ SDKVersion: '3.8.12' }),
    loadFontFace(options) {
      requests.push(options)
      assert.deepEqual(Array.from(options.scopes), ['webview', 'native'])
      assert.equal(options.global, true)
      assert.ok(options.source.startsWith('url("data:font/truetype;charset=utf-8;base64,'))
      options.success({ status: 'loaded' })
    },
  })
  const canvas = () => {
    let font = '', resolved = false
    const context = {
      get font() { return font },
      set font(value) { if (font !== value) resolved = available; font = value },
      measureText: text => resolved ? testTextMetrics(text, context.font) : { width: 100 },
    }
    return context
  }
  const first = canvas()
  const loading = api.prepareMiniFonts(first)
  setTimeout(() => { available = true }, 40)
  await loading
  assert.equal(requests.length, 2)
  await api.prepareMiniFonts(first)
  assert.equal(requests.length, 2)
  await api.prepareMiniFonts(canvas())
  assert.equal(requests.length, 2, 'global fonts are shared across reader pages')
})

test('a native font callback that succeeds without applying the font reports measured evidence and can retry', async () => {
  let available = false
  const api = loadRuntime({ getAppBaseInfo: () => ({ SDKVersion: '3.8.12' }), loadFontFace: ({ success }) => success({ status: 'loaded' }) })
  const context = { font: '', measureText: text => available ? testTextMetrics(text, context.font) : { width: 100 } }
  await assert.rejects(api.prepareMiniFonts(context), /3\.8\.12.*100\.0\/100\.0.*67\.1\/42\.2/)
  available = true
  await api.prepareMiniFonts(context)
})

test('missing bundled glyphs never fall back to a network resource', async () => {
  const requests = []
  const api = loadRuntime({ getAppBaseInfo: () => ({ SDKVersion: '3.18.2' }), loadFontFace(options) {
    requests.push(options.source)
    options.success({ status: 'loaded' })
  }, request() { assert.fail('network requests are forbidden') }, downloadFile() { assert.fail('external resources are forbidden') } })
  const context = { font: '', measureText: () => ({ width: 60 }) }
  await assert.rejects(api.prepareMiniFonts(context), /包内字体未生效.*60\.0\/60\.0/)
  assert.equal(requests.length, 2)
  assert.ok(requests.every(source => source.startsWith('url("data:')))
})

function offlineFontRuntime({ fileWorks = true, bufferWorks = true, remoteBuffer = false } = {}) {
  const files = new Map(), buffers = new Map(), revoked = [], registrations = []
  let applied = false
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: { wx: {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getAppBaseInfo: () => ({ SDKVersion: '3.18.2' }),
    base64ToArrayBuffer(encoded) { return Uint8Array.from(Buffer.from(encoded, 'base64')).buffer },
    getFileSystemManager: () => ({ writeFileSync(path, bytes) { files.set(path, Buffer.from(new Uint8Array(bytes))) } }),
    createBufferURL(bytes) {
      const url = remoteBuffer ? 'https://example.invalid/font.ttf' : 'wxblob://font/' + buffers.size
      buffers.set(url, Buffer.from(new Uint8Array(bytes)))
      return url
    },
    revokeBufferURL(url) { revoked.push(url) },
    loadFontFace(options) {
      registrations.push(options)
      const url = options.source.slice(5, -2)
      if (url.startsWith('data:')) return options.success({ status: 'loaded' }) // The reported Android failure.
      assert.deepEqual(Array.from(options.scopes), ['native'])
      assert.equal(options.global, true)
      if (url.startsWith('wxfile:') && fileWorks || url.startsWith('wxblob:') && bufferWorks) {
        applied = true
        options.success({ status: 'loaded' })
      } else options.fail({ errMsg: 'unsupported local source' })
    },
    request() { assert.fail('offline font recovery must not request the network') },
    downloadFile() { assert.fail('offline font recovery must not download a font') },
  } } })
  const fonts = sandbox.load('shared/fonts.js')
  const context = { font: '', measureText(text) { return applied ? testTextMetrics(text, this.font) : { width: 60 } } }
  return { fonts, context, files, buffers, registrations, revoked }
}

test('inactive native Data URL recovers from identical package bytes in local TTF files and shares the result', async () => {
  const state = offlineFontRuntime()
  await state.fonts.prepareMiniFonts(state.context)
  assert.equal(state.registrations.length, 4)
  assert.equal(state.buffers.size, 0, 'the memory source is not created if local files work')
  const expected = ['BarlowSemiCondensed-Medium.ttf', 'Bravura.ttf'].map(name => readFileSync(new URL('../packages/numbered-notation/src/font-assets/' + name, import.meta.url)))
  assert.deepEqual([...state.files.values()], expected, 'local transport must preserve the original TTF bytes')
  assert.equal(state.fonts.inspectMiniFonts().offline[0].status.includes('字宽通过'), true)
  const next = { ...state.context }
  await state.fonts.prepareMiniFonts(next)
  assert.equal(state.registrations.length, 4, 'a new canvas uses the registered font without another transport')
})

test('a rejected local file source tries local memory URLs, retains successful resources and never downloads', async () => {
  const state = offlineFontRuntime({ fileWorks: false })
  await state.fonts.prepareMiniFonts(state.context)
  assert.equal(state.registrations.length, 6)
  assert.deepEqual([...state.buffers.values()], [...state.files.values()])
  assert.deepEqual(state.revoked, [], 'successful memory resources must stay alive for later canvases')
  const attempts = state.fonts.inspectMiniFonts().offline
  assert.match(attempts[0].status, /unsupported local source/)
  assert.match(attempts[1].status, /字宽通过/)
})

test('rejected offline native sources report each width and release failed memory URLs', async () => {
  const state = offlineFontRuntime({ fileWorks: false, bufferWorks: false })
  await assert.rejects(state.fonts.prepareMiniFonts(state.context), /纯本地字体来源均未通过/)
  assert.deepEqual(state.revoked, [...state.buffers.keys()])
  const attempts = state.fonts.inspectMiniFonts().offline
  assert.equal(attempts.length, 2)
  for (const attempt of attempts) assert.deepEqual(Array.from(attempt.widths), [60, 60])
})

test('memory font recovery refuses an external URL returned by the platform adapter', async () => {
  const state = offlineFontRuntime({ fileWorks: false, remoteBuffer: true })
  await assert.rejects(state.fonts.prepareMiniFonts(state.context), /纯本地字体来源均未通过/)
  assert.equal(state.registrations.length, 4, 'external memory URLs must never reach loadFontFace')
  assert.deepEqual(state.revoked, ['https://example.invalid/font.ttf'])
  assert.match(state.fonts.inspectMiniFonts().offline[1].status, /不是微信本地资源/)
})

test('old base libraries report an upgrade requirement without external resources', async () => {
  const api = loadRuntime({ getAppBaseInfo: () => ({ SDKVersion: '3.7.8' }), loadFontFace() { assert.fail('unsupported source must not be loaded') } })
  await assert.rejects(api.registerMiniFonts(), /3\.7\.8.*升级微信/)
})

test('library introduction persists dismissal and tolerates unavailable storage', () => {
  const source = readFileSync(new URL('./pages/library/index.js', import.meta.url), 'utf8')
  const storage = new Map()
  let unavailable = false
  function openLibrary() {
    let definition
    runInNewContext(source, {
      require: () => ({ searchCatalog: () => Promise.resolve([]), readScoreFavorites: () => new Set(), readSetting: (_key, fallback) => fallback, catalogGroups: () => [], libraryIndexLayout: () => ({ entries: [], capacity: 2, itemHeight: 18, fontSize: 13 }) }),
      wx: {
        getStorageSync(key) {
          if (unavailable) throw new Error('Storage unavailable')
          return storage.get(key)
        },
        setStorageSync(key, value) {
          if (unavailable) throw new Error('Storage unavailable')
          storage.set(key, value)
        },
      },
      Page: value => { definition = value },
    })
    const page = { ...definition, setData(value) { Object.assign(this.data, value) } }
    page.onLoad()
    return page
  }
  const first = openLibrary()
  assert.equal(first.data.showGuide, true)
  first.dismissGuide()
  assert.equal(first.data.showGuide, false)
  assert.equal(openLibrary().data.showGuide, false)
  unavailable = true
  const noStorage = openLibrary()
  assert.equal(noStorage.data.showGuide, true)
  noStorage.dismissGuide()
  assert.equal(noStorage.data.showGuide, false)
})

test('native navigation returns to the library and only browsing pages are packaged', () => {
  let definition
  let pages = [{ route: 'pages/library/index' }, { route: 'pages/reader/index' }]
  const destinations = []
  runInNewContext(readFileSync(new URL('./components/navigation/index.js', import.meta.url), 'utf8'), {
    require: () => ({ hash: '1234abcd' }),
    Component: value => { definition = value }, getCurrentPages: () => pages,
    wx: {
      getWindowInfo: () => ({ statusBarHeight: 24, windowWidth: 390 }),
      getMenuButtonBoundingClientRect: () => ({ top: 30, bottom: 62, left: 290 }),
      navigateBack: ({ delta }) => destinations.push(`back ${delta}`),
      reLaunch: ({ url }) => destinations.push(url),
    },
  })
  const navigation = { data: { ...definition.data }, ...definition.methods, setData(value) { Object.assign(this.data, value) } }
  definition.lifetimes.attached.call(navigation)
  assert.equal(navigation.data.top, 24)
  assert.equal(navigation.data.height, 44)
  assert.equal(navigation.data.right, 108)
  navigation.goHome()
  pages = [{ route: 'pages/reader/index' }]
  navigation.goHome()
  assert.deepEqual(destinations, ['back 1', '/pages/library/index'])
  const config = JSON.parse(readFileSync(new URL('./app.json', import.meta.url)))
  assert.deepEqual(config.pages, ['pages/library/index'])
  assert.deepEqual(config.subPackages, [{ root: 'pages/reader', pages: ['index', 'font-diagnostic/index'] }])
})

test('reads compressed catalog sources and draws both notations with Canvas and no DOM', async () => {
  const title = '练习 A & B'
  const sourcePath = 'exercises/test.m3n'
  const source = '{title="练习 A & B"} {4/4}\nN: {p}{lg}1 2 3 4{/lg} | 5 4 3 2 |||\nL: 甲 乙 丙 丁 | 戊 己 庚 辛'
  const compressed = Uint8Array.from(gzipSync(JSON.stringify({ [sourcePath]: source }))).buffer
  let sourceRequests = 0
  const api = loadRuntime({
    getFileSystemManager: () => ({ readFileSync(path) {
      if (path === 'library/catalog.json') return Uint8Array.from(Buffer.from(JSON.stringify({
        scores: [{ slug: 'test', sourcePath, title, titleSortKey: 'lianxi', searchText: '练习 a & b' }],
      }))).buffer
      assert.equal(path, 'library/scores.gz.br')
      if (++sourceRequests === 1) throw new Error('文件读取失败')
      return compressed
    } }),
    loadFontFace({ source, success }) {
      assert.ok(source.startsWith('url("data:font/truetype;charset=utf-8;base64,'))
      success()
    },
  })
  assert.equal((await api.searchCatalog('练习'))[0].slug, 'test')
  assert.equal((await api.searchCatalog('无匹配')).length, 0)
  await assert.rejects(api.readScore('test'), /文件读取失败/)
  const score = await api.readScore('test')
  assert.equal(score.title, title)

  const textDrawn = new Set()
  let twos = 0
  let paths = 0
  const context = new Proxy({
    globalAlpha: 1,
    font: '10px sans-serif',
    measureText: text => {
      assert.match(context.font, /^(?:(?:normal|italic|oblique) )?(?:[1-9]00|bold) [\d.]+px /, 'native measurement must preserve an explicit font weight')
      return testTextMetrics(text, context.font)
    },
    fillText: text => {
      assert.match(context.font, /^(?:(?:normal|italic|oblique) )?(?:[1-9]00|bold) [\d.]+px /, 'native drawing must preserve an explicit font weight')
      textDrawn.add(text)
      if (text === '2') twos++
    },
    beginPath: () => { paths++ },
  }, { get: (target, key) => target[key] ?? ((...args) => {
    assert.ok(args.every(arg => typeof arg !== 'number' || Number.isFinite(arg)), String(key))
  }) })
  for (const notation of ['movable', 'staff']) {
    const layout = await api.layoutMiniScore(score, notation, context)
    assert.ok(layout.pages.length >= 1)
    for (const page of [...layout.pages, layout.continuous()]) {
      textDrawn.clear()
      paths = 0
      const image = api.scoreImageSize(page, 1800)
      assert.ok(image.width > 0 && image.height > 0 && image.width * image.height <= 6_000_000)
      api.drawScorePage(context, page, image.width, image.height)
      assert.ok(textDrawn.has(title), notation + ' title')
      assert.ok(textDrawn.has('甲'), notation + ' lyrics')
      assert.ok(paths > 0, notation + ' paths')
    }
    const withoutLyrics = api.scoreDisplayDocument(score, false)
    let notesWithPitchTwo = 0
    for (const measureNumbers of [false, true]) {
      const continuous = await api.layoutMiniScore(withoutLyrics, notation, context, undefined, { paged: false, measureNumbers })
      assert.equal(continuous.pages.length, 1)
      const page = continuous.continuous()
      textDrawn.clear()
      twos = 0
      api.drawScorePage(context, page, page.width, page.height)
      assert.ok(textDrawn.has(title), notation + ' continuous title')
      assert.ok(!textDrawn.has('甲'), notation + ' hidden lyrics')
      if (measureNumbers) assert.equal(twos, notesWithPitchTwo + 1, notation + ' last measure number')
      else notesWithPitchTwo = twos
    }
  }
})

test('native library shares categories and favorite groups, persists stars and keeps search results ordered', async () => {
  const values = new Map()
  const entries = ['Charlie', 'Alpha', 'Bravo'].map((title, index) => ({
    slug: title.toLowerCase(), title, titleSortKey: title.toLowerCase(), searchText: title.toLowerCase(),
    keySignature: 'C', timeSignature: '4/4', tempo: 80, hasLyrics: false, hasBass: false,
    category: { id: index === 0 ? 'second' : 'first', title: index === 0 ? '第二类' : '第一类', order: index === 0 ? 1 : 0, itemOrder: index },
  }))
  const api = loadRuntime({
    getStorageSync: key => values.get(key), setStorageSync: (key, value) => values.set(key, value),
    getFileSystemManager: () => ({ readFileSync: () => Uint8Array.from(Buffer.from(JSON.stringify({ scores: entries, sourceFile: 'library/scores-' + 'a'.repeat(24) }))).buffer, unlinkSync() {} }),
  })
  const scores = await api.searchCatalog()
  const favorites = api.readScoreFavorites()
  assert.deepEqual(Array.from(api.catalogGroups(scores, favorites, true), group => group.title), ['第一类', '第二类'])
  favorites.add('preset:charlie')
  assert.equal(api.writeScoreFavorites(favorites), true)
  const groups = api.catalogGroups(scores, api.readScoreFavorites(), false)
  assert.deepEqual(Array.from(groups, group => group.title), ['收藏', 'A', 'B'])
  assert.equal(groups.flatMap(group => group.items).length, 3)
  assert.equal(groups[0].items[0].favorite, true)
  assert.deepEqual(Array.from(await api.searchCatalog('bravo'), score => score.slug), ['bravo'])
})

