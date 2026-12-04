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

test('registered HTTPS URLs identify the exact hosted font bytes', async () => {
  const requests = []
  const api = loadRuntime({ loadFontFace(options) { requests.push(options); options.success() } })
  await api.registerMiniFonts()
  assert.equal(requests.length, 2)
  for (const request of requests) {
    const url = new URL(request.source.slice(5, -2))
    assert.equal(url.origin, 'https://score.cheesefans.com')
    const file = request.family === 'Bravura' ? 'Bravura.ttf' : 'BarlowSemiCondensed-Medium.ttf'
    assert.equal(url.pathname, '/fonts/' + file)
    const bytes = readFileSync(new URL('../packages/numbered-notation/src/font-assets/' + file, import.meta.url))
    let hash = 2166136261
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
    assert.equal(url.searchParams.get('v'), hash.toString(16))
  }
})

test('first-party HTTPS fonts are shared and delayed activation refreshes a Canvas cached fallback face', async () => {
  const requests = []
  let available = false
  const api = loadRuntime({
    getAppBaseInfo: () => ({ SDKVersion: '3.8.12' }),
    loadFontFace(options) {
      requests.push(options)
      assert.deepEqual(Array.from(options.scopes), ['webview', 'native'])
      assert.equal(options.global, true)
      assert.match(options.source, /^url\("https:\/\/score\.cheesefans\.com\/fonts\/[A-Za-z-]+\.ttf\?v=[0-9a-f]+"\)$/)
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

test('missing HTTPS glyphs fail visibly without alternative hosts or download APIs', async () => {
  const requests = []
  const api = loadRuntime({ getAppBaseInfo: () => ({ SDKVersion: '3.18.2' }), loadFontFace(options) {
    requests.push(options.source)
    options.success({ status: 'loaded' })
  }, request() { assert.fail('network requests are forbidden') }, downloadFile() { assert.fail('external resources are forbidden') } })
  const context = { font: '', measureText: () => ({ width: 60 }) }
  await assert.rejects(api.prepareMiniFonts(context), /字体未生效.*60\.0\/60\.0/)
  assert.equal(requests.length, 2)
  assert.ok(requests.every(source => source.startsWith('url("https://score.cheesefans.com/fonts/')))
})

test('integer-rounded Android advances pass normal score preparation', async () => {
  const api = loadRuntime({ loadFontFace: ({ success }) => success() })
  await api.prepareMiniFonts({ font: '', measureText: text => ({ width: text === '\ue050' ? 67 : 42 }) })
})

test('concurrent registration shares one request per font; partial failures can retry', async () => {
  const callbacks = []
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: { wx: {
    loadFontFace(options) { callbacks.push(options) },
    request() { assert.fail('no request API') },
    downloadFile() { assert.fail('no download API') },
    getFileSystemManager() { assert.fail('no font file writes') },
  } } })
  const fonts = sandbox.load('shared/fonts.js')
  const first = fonts.registerMiniFonts()
  assert.equal(fonts.registerMiniFonts(), first)
  assert.equal(callbacks.length, 2)
  callbacks[0].success()
  callbacks[1].fail({ errMsg: 'network unavailable' })
  await assert.rejects(first, /Bravura.*network unavailable/)
  const retry = fonts.registerMiniFonts()
  assert.equal(callbacks.length, 4)
  callbacks[2].success()
  callbacks[3].success()
  await retry
})

test('synchronous registration errors are reported and retryable', async () => {
  let broken = true
  const api = loadRuntime({ loadFontFace({ success }) {
    if (broken) throw new Error('native bridge unavailable')
    success()
  } })
  await assert.rejects(api.registerMiniFonts(), /native bridge unavailable/)
  broken = false
  await api.registerMiniFonts()
})

test('registration timeout cannot be overwritten by a late callback and allows retry', async () => {
  const timers = new Set(), callbacks = []
  const sandbox = createSandbox(testRoot, { route: 'reader', globals: {
    setTimeout(callback, delay) { assert.equal(delay, 10000); timers.add(callback); return callback },
    clearTimeout(callback) { timers.delete(callback) },
    wx: { loadFontFace(options) { callbacks.push(options) } },
  } })
  const fonts = sandbox.load('shared/fonts.js')
  const first = fonts.registerMiniFonts()
  for (const timer of [...timers]) timer()
  await assert.rejects(first, /注册超时/)
  for (const callback of callbacks) callback.success()
  const retry = fonts.registerMiniFonts()
  callbacks[2].success(); callbacks[3].success()
  await retry
  assert.equal(timers.size, 0)
})

test('HTTPS font loading does not impose the Data URL minimum SDK', async () => {
  let requests = 0
  const api = loadRuntime({ getAppBaseInfo: () => ({ SDKVersion: '3.7.8' }), loadFontFace({ success }) { requests++; success() } })
  await api.registerMiniFonts()
  assert.equal(requests, 2)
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

test('native navigation returns to the library and reader, practice and lazy audio packages are registered', () => {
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
      navigateTo: ({ url }) => destinations.push('push ' + url),
      redirectTo: ({ url }) => destinations.push('replace ' + url),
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
  pages = [{ route: 'pages/library/index' }]
  navigation.data.section = 'library'
  navigation.openSection({ currentTarget: { dataset: { section: 'metronome' } } })
  assert.equal(destinations.at(-1), 'push /pages/metronome/index')
  pages.push({ route: 'pages/metronome/index' })
  navigation.data.section = 'metronome'
  navigation.openSection({ currentTarget: { dataset: { section: 'scales' } } })
  assert.equal(destinations.at(-1), 'replace /pages/scales/index')
  navigation.openSection({ currentTarget: { dataset: { section: 'library' } } })
  assert.equal(destinations.at(-1), 'back 1')
  const config = JSON.parse(readFileSync(new URL('./app.json', import.meta.url)))
  assert.deepEqual(config.pages, ['pages/library/index', 'pages/metronome/index', 'pages/scales/index'])
  assert.deepEqual(config.subPackages, [{ root: 'pages/reader', pages: ['index'] }, { root: 'tone-piano', pages: [] }, { root: 'tone-instruments', pages: [] }])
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
      assert.ok(source.startsWith('url("https://score.cheesefans.com/fonts/'))
      success()
    },
  })
  assert.equal((await api.searchCatalog('练习'))[0].slug, 'test')
  assert.equal((await api.searchCatalog('无匹配')).length, 0)
  await assert.rejects(api.readScore('test'), /文件读取失败/)
  const score = await api.readScore('test')
  assert.equal(score.title, title)

  const textDrawn = new Set()
  const drawnColors = []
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
      drawnColors.push(context.fillStyle)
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
      const anchors = api.scoreElementAnchors(page)
      assert.ok(anchors.length >= 8, notation + ' playable note anchors')
      const first = anchors[0]
      assert.ok(Number.isFinite(first.x) && Number.isFinite(first.y))
      const element = { xmlId: first.id, rendition: 1 }
      assert.equal(api.scorePageHasElements(page, [element]), true)
      assert.equal(api.scorePageHasElements(page, [{ xmlId: 'missing', rendition: 1 }]), false)
      drawnColors.length = 0
      api.drawScorePage(context, page, image.width, image.height, [element])
      assert.ok(drawnColors.includes('#1683ff'), notation + ' active note highlighted')
      assert.ok(drawnColors.some(color => color !== '#1683ff'), notation + ' other notes retain color')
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

