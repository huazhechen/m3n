import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'

const runtime = readFileSync(new URL('./dist/shared/runtime.js', import.meta.url), 'utf8')

function loadRuntime(wx, timers = {}) {
  const module = { exports: {} }
  runInNewContext(runtime, { module, exports: module.exports, wx, setTimeout, ...timers })
  return module.exports
}

test('library introduction persists dismissal and tolerates unavailable storage', () => {
  const source = readFileSync(new URL('./pages/library/index.js', import.meta.url), 'utf8')
  const storage = new Map()
  let unavailable = false
  function openLibrary() {
    let definition
    runInNewContext(source, {
      require: () => ({ searchCatalog: () => Promise.resolve([]) }),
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

test('native title menu avoids the capsule, navigates directly, and closes on hide', () => {
  let definition
  const destinations = []
  let depth = 2
  runInNewContext(readFileSync(new URL('./components/navigation/index.js', import.meta.url), 'utf8'), {
    Component: value => { definition = value },
    getCurrentPages: () => Array(depth),
    wx: {
      getWindowInfo: () => ({ statusBarHeight: 24, windowWidth: 390 }),
      getMenuButtonBoundingClientRect: () => ({ top: 30, bottom: 62, left: 290 }),
      navigateTo: ({ url }) => destinations.push(url),
      navigateBack: () => destinations.push('back'),
      reLaunch: ({ url }) => destinations.push(url),
    },
  })
  const navigation = { data: { ...definition.data }, ...definition.methods, setData(value) { Object.assign(this.data, value) } }
  definition.lifetimes.attached.call(navigation)
  assert.equal(navigation.data.top, 24)
  assert.equal(navigation.data.height, 44)
  assert.equal(navigation.data.right, 108)
  for (const tool of ['scales', 'metronome']) {
    navigation.toggle()
    navigation.openTool({ currentTarget: { dataset: { tool } } })
    assert.equal(navigation.data.open, false)
  }
  navigation.toggle()
  definition.pageLifetimes.hide.call(navigation)
  assert.equal(navigation.data.open, false)
  navigation.goBack()
  depth = 1
  navigation.goBack()
  assert.deepEqual(destinations, ['/pages/scales/index', '/pages/metronome/index', 'back', '/pages/library/index'])
  const config = JSON.parse(readFileSync(new URL('./app.json', import.meta.url)))
  assert.deepEqual(config.pages, ['pages/library/index', 'pages/reader/index', 'pages/metronome/index', 'pages/scales/index'])
})

test('reads compressed catalog sources and draws both notations with Canvas and no DOM', async () => {
  const title = '练习 A & B'
  const sourcePath = 'exercises/test.m3n'
  const source = '{title="练习 A & B"} {4/4}\nN: {p}{lg}1 2 3 4{/lg} | 5 4 3 2 |||\nL: 甲 乙 丙 丁 | 戊 己 庚 辛'
  const compressed = Uint8Array.from(gzipSync(JSON.stringify({ [sourcePath]: source }))).buffer
  let sourceRequests = 0
  const api = loadRuntime({
    request({ url, method, success, fail }) {
      assert.equal(method, 'GET')
      if (url.endsWith('/score-catalog.json')) {
        success({ statusCode: 200, data: {
          scores: [{ slug: 'test', sourcePath, title, titleSortKey: 'lianxi', searchText: '练习 a & b' }],
          bundles: { sources: { url: '/assets/example.json.gz' } },
        } })
      } else {
        assert.match(url, /\/assets\/example\.json\.gz$/)
        if (++sourceRequests === 1) fail(new Error('网络中断'))
        else success({ statusCode: 200, data: compressed })
      }
    },
    loadFontFace({ source, success }) {
      assert.ok(source.startsWith('url("data:font/ttf;base64,'))
      success()
    },
  })
  assert.equal((await api.searchCatalog('练习'))[0].slug, 'test')
  assert.equal((await api.searchCatalog('无匹配')).length, 0)
  await assert.rejects(api.readScore('test'), /网络中断/)
  const score = await api.readScore('test')
  assert.equal(score.title, title)
  assert.equal(api.compilePlayback(score).notes.length, 8)

  const textDrawn = new Set()
  let paths = 0
  const context = new Proxy({
    globalAlpha: 1,
    measureText: text => ({ width: [...text].length * 8 }),
    fillText: text => textDrawn.add(text),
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
      assert.ok(paths > 0, notation + ' paths')
    }
  }
})

test('cancels pending audio startup and resumes a sustained note from the paused position', async () => {
  const intervals = new Set()
  const api = loadRuntime({}, {
    setInterval: callback => { intervals.add(callback); return callback },
    clearInterval: callback => intervals.delete(callback),
  })
  const starts = []
  let resume
  let closes = 0
  let ended = 0
  const audio = {
    currentTime: 0,
    destination: {},
    resume: () => new Promise(resolve => { resume = resolve }),
    close: () => { closes++ },
    createGain: () => ({ connect() {}, disconnect() {}, gain: {
      setValueAtTime() {}, linearRampToValueAtTime() {},
    } }),
    createOscillator: () => ({ frequency: {}, connect() {}, disconnect() {}, start: time => starts.push(time), stop() {} }),
  }
  const player = api.createRealtimePlayer({
    notes: [{ start: 0, end: 2, pitch: 69, velocity: 96 }],
    tempos: [{ beat: 0, qpm: 120 }, { beat: 1, qpm: 60 }],
    beats: 2,
  }, audio, { onTime() {}, onEnded() { ended++ } })
  const cancelled = player.play()
  player.pause()
  resume()
  assert.equal(await cancelled, false)
  assert.equal(starts.length, 0)

  const first = player.play()
  resume()
  assert.equal(await first, true)
  assert.equal(starts.length, 1)
  audio.currentTime = .6
  player.pause()
  const resumed = player.play()
  resume()
  assert.equal(await resumed, true)
  assert.equal(starts.length, 2)
  audio.currentTime = 1.65
  for (const tick of intervals) tick()
  assert.equal(ended, 1)
  assert.equal(intervals.size, 0)
  player.destroy()
  assert.equal(closes, 1)
})
