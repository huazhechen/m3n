import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'

const rendering = readFileSync(new URL('./dist/pages/reader/rendering.js', import.meta.url), 'utf8')
const runtime = readFileSync(new URL('./dist/shared/runtime.js', import.meta.url), 'utf8')

function loadRuntime(wx, timers = {}) {
  const module = { exports: {} }
  const globals = { wx, console: { ...console, info() {}, group() {}, groupEnd() {}, groupCollapsed() {} }, ArrayBuffer, Uint8Array, WebAssembly: undefined, WXWebAssembly: {
    Memory: WebAssembly.Memory,
    Table: WebAssembly.Table,
    instantiate(path, imports) {
      assert.equal(path, 'shared/vorbis.wasm')
      return WebAssembly.instantiate(readFileSync(new URL('./dist/' + path, import.meta.url)), imports)
    },
  }, setTimeout, clearTimeout, setInterval, clearInterval, ...timers }
  const testRuntime = runtime.replace(/env:"[^"]*",storageRoot:"[^"]*"/, 'env:"test-env",storageRoot:"cloud://test.bucket/resources"')
  assert.notEqual(testRuntime, runtime, 'runtime cloud configuration must be injectable')
  runInNewContext(testRuntime, { module, exports: module.exports, ...globals })
  const renderer = { exports: {} }
  runInNewContext(rendering, { module: renderer, exports: renderer.exports, ...globals })
  return { ...module.exports, ...renderer.exports }
}

test('library introduction persists dismissal and tolerates unavailable storage', () => {
  const source = readFileSync(new URL('./pages/library/index.js', import.meta.url), 'utf8')
  const storage = new Map()
  let unavailable = false
  function openLibrary() {
    let definition
    runInNewContext(source, {
      require: () => ({ searchCatalog: () => Promise.resolve([]), readScoreFavorites: () => new Set(), readSetting: (_key, fallback) => fallback, catalogGroups: () => [] }),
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
  let pages = [{ route: 'pages/library/index' }, { route: 'pages/reader/index' }]
  runInNewContext(readFileSync(new URL('./components/navigation/index.js', import.meta.url), 'utf8'), {
    Component: value => { definition = value },
    getCurrentPages: () => pages,
    wx: {
      getWindowInfo: () => ({ statusBarHeight: 24, windowWidth: 390 }),
      getMenuButtonBoundingClientRect: () => ({ top: 30, bottom: 62, left: 290 }),
      navigateTo: ({ url }) => destinations.push(url),
      navigateBack: ({ delta }) => destinations.push(`back ${delta}`),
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
  navigation.goHome()
  pages = [{ route: 'pages/reader/index' }]
  navigation.goHome()
  pages = [{ route: 'pages/scales/index' }, { route: 'pages/reader/index' }]
  navigation.goHome()
  pages = [{ route: 'pages/library/index' }, { route: 'pages/reader/index' }, { route: 'pages/metronome/index' }]
  navigation.goHome()
  pages = [{ route: 'pages/library/index' }]
  navigation.goHome()
  assert.deepEqual(destinations, ['/pages/scales/index', '/pages/metronome/index', 'back 1', '/pages/library/index', '/pages/library/index', 'back 2'])
  const config = JSON.parse(readFileSync(new URL('./app.json', import.meta.url)))
  assert.deepEqual(config.pages, ['pages/library/index', 'pages/metronome/index', 'pages/scales/index'])
  assert.deepEqual(config.subPackages, [{ root: 'pages/reader', pages: ['index'] }])
})

test('reads compressed catalog sources and draws both notations with Canvas and no DOM', async () => {
  const title = '练习 A & B'
  const sourcePath = 'exercises/test.m3n'
  const source = '{title="练习 A & B"} {4/4}\nN: {p}{lg}1 2 3 4{/lg} | 5 4 3 2 |||\nL: 甲 乙 丙 丁 | 戊 己 庚 辛'
  const compressed = Uint8Array.from(gzipSync(JSON.stringify({ [sourcePath]: source }))).buffer
  let sourceRequests = 0
  const files = new Map()
  const sourceFile = 'library/scores-' + 'a'.repeat(24)
  const api = loadRuntime({
    getFileSystemManager: () => ({ readFileSync: path => files.get(path), unlinkSync: path => files.delete(path) }),
    cloud: {
      init: () => {},
      async downloadFile({ fileID }) {
        assert.ok(fileID.startsWith('cloud://test.bucket/resources/library/'))
        if (fileID.includes('/catalog-')) {
          files.set('/temp/catalog', Uint8Array.from(Buffer.from(JSON.stringify({
            scores: [{ slug: 'test', sourcePath, title, titleSortKey: 'lianxi', searchText: '练习 a & b' }], sourceFile,
          }))).buffer)
          return { tempFilePath: '/temp/catalog', statusCode: 200 }
        }
        assert.ok(fileID.endsWith(sourceFile))
        if (++sourceRequests === 1) throw new Error('网络中断')
        files.set('/temp/source', compressed)
        return { tempFilePath: '/temp/source', statusCode: 200 }
      },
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
  let twos = 0
  let paths = 0
  const context = new Proxy({
    globalAlpha: 1,
    measureText: text => ({ width: [...text].length * 8 }),
    fillText: text => {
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

function nativeAudio() {
  const processors = []
  const hits = []
  const parameter = () => ({ value: 0, setTargetAtTime() {} })
  const node = () => ({ connect() {}, disconnect() {} })
  const audio = {
    currentTime: 0, sampleRate: 44100, destination: {}, closes: 0, hits,
    resume: async () => {}, close: async () => { audio.closes++ },
    createGain: () => ({ ...node(), gain: parameter() }),
    createBiquadFilter: () => ({ ...node(), frequency: parameter(), Q: parameter() }),
    createDynamicsCompressor: () => ({ ...node(), threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter() }),
    createBuffer: (_channels, length, rate) => {
      const data = new Float32Array(length)
      return { duration: length / rate, getChannelData: () => data }
    },
    createBufferSource: () => {
      const source = { ...node(), buffer: null, start() { hits.push(source.buffer) }, stop() {} }
      return source
    },
    createScriptProcessor: () => { const processor = node(); processors.push(processor); return processor },
    render() {
      const left = new Float32Array(1024), right = new Float32Array(1024)
      const buffer = { getChannelData: channel => channel === 0 ? left : right }
      processors[0].onaudioprocess({ outputBuffer: buffer })
      const output = [new Float32Array(1024), new Float32Array(1024)]
      processors[1].onaudioprocess({ inputBuffer: buffer, outputBuffer: { getChannelData: channel => output[channel] } })
      audio.currentTime += 1024 / audio.sampleRate
      return output
    },
  }
  return audio
}

test('shared synthesis uses WXWebAssembly, cancels startup, resumes notes and drains output', async () => {
  const intervals = new Set()
  const api = loadRuntime({}, {
    setInterval: callback => { intervals.add(callback); return callback },
    clearInterval: callback => intervals.delete(callback),
  })
  const audio = nativeAudio()
  let resume
  audio.resume = () => new Promise(resolve => { resume = resolve })
  let ended = 0
  let position = 0
  let dynamics = false
  const player = api.createRealtimePlayer({
    notes: [{ channel: 0, start: 0, end: 2, pitch: 69, velocity: 96 },
      { channel: 9, start: 0, end: .25, pitch: 37, velocity: 96 }],
    meters: [{ beat: 0, count: 4, unit: 4 }],
    tempos: [{ beat: 0, qpm: 120 }, { beat: 1, qpm: 60 }], beats: 2,
  }, audio, { onTime: seconds => { position = seconds }, onEnded() { ended++ }, dynamicsEnabled: () => dynamics })
  const cancelled = player.play('synth')
  player.pause()
  resume()
  assert.equal(await cancelled, false)
  assert.equal(intervals.size, 0)
  const first = player.play('synth')
  resume()
  assert.equal(await first, true)
  assert.equal(audio.hits.length, 1)
  const hit = audio.hits[0].getChannelData(0)
  assert.ok(hit.every(Number.isFinite) && hit.some(value => value !== 0))
  let energy = 0
  function render(count) {
    for (let block = 0; block < count; block++) {
      for (const samples of audio.render()) {
        assert.ok(samples.every(Number.isFinite))
        assert.ok(samples.every(value => Math.abs(value) <= .94001))
        energy += samples.reduce((sum, value) => sum + value * value, 0)
      }
      for (const tick of intervals) tick()
    }
  }
  render(20)
  assert.ok(energy > .001)
  const pausedAt = position
  player.pause()
  assert.equal(intervals.size, 0)
  dynamics = true
  const resumed = player.play('synth')
  resume()
  assert.equal(await resumed, true)
  const previousEnergy = energy
  render(10)
  assert.ok(position > pausedAt && position < 1)
  assert.ok(energy > previousEnergy + .001)
  render(180)
  assert.equal(ended, 1)
  assert.equal(intervals.size, 0)
  player.destroy()
  player.destroy()
  assert.equal(audio.closes, 1)
  assert.equal(await player.play('synth'), false)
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
    cloud: { init() {}, async downloadFile() { return { tempFilePath: '/temp/catalog', statusCode: 200 } } },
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

test('native reading settings persist separately from temporary lyrics and release the screen on hide', async () => {
  const values = new Map([['m3n:notation-mode', 'movable'], ['m3n:render-mode', 'continuous']])
  const keepScreen = []
  const api = loadRuntime({ getStorageSync: key => values.get(key), setStorageSync: (key, value) => values.set(key, value) })
  let definition
  runInNewContext(readFileSync(new URL('./pages/reader/index.js', import.meta.url), 'utf8'), {
    require: () => api,
    Page: value => { definition = value },
    wx: { setKeepScreenOn: ({ keepScreenOn }) => keepScreen.push(keepScreenOn) },
  })
  const page = { ...definition, data: { ...definition.data }, setData(value) { Object.assign(this.data, value) } }
  page.onLoad({ slug: 'exercise' })
  assert.equal(page.data.notation, 'movable')
  assert.equal(page.data.paged, false)
  let layouts = 0
  page.renderScore = () => { layouts++ }
  page.data.loading = false
  page.onShow()
  assert.equal(keepScreen.at(-1), true)
  for (const setting of ['paged', 'measureNumbers', 'showLyrics', 'dynamicsEnabled']) {
    page.toggleReadingSetting({ currentTarget: { dataset: { setting } } })
  }
  assert.equal(layouts, 3)
  assert.equal(values.get('m3n:render-mode'), 'paged')
  assert.equal(values.get('m3n:measure-numbers'), '1')
  assert.equal(values.get('m3n:dynamics-enabled'), '0')
  assert.equal(page.data.showLyrics, false)
  assert.equal(values.has('m3n:show-lyrics'), false)
  page.onHide()
  assert.equal(keepScreen.at(-1), false)
  page.onShow()
  assert.equal(keepScreen.at(-1), true)
  page.onUnload()
  assert.equal(keepScreen.at(-1), false)
})

test('native metronome schedules silent beats, updates accents without stopping and bounds audio practice time', async () => {
  const intervals = new Set()
  const lights = new Set()
  const api = loadRuntime({}, {
    setInterval: callback => { intervals.add(callback); return callback },
    clearInterval: callback => intervals.delete(callback),
    setTimeout: callback => { lights.add(callback); return callback },
    clearTimeout: callback => lights.delete(callback),
  })
  const frequencies = []
  const beats = []
  const context = {
    currentTime: 0, destination: {}, resume: async () => {}, close: async () => {},
    createGain: () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createOscillator: () => {
      const frequency = { value: 0 }
      return { frequency, connect() {}, disconnect() {}, start() { frequencies.push(frequency.value) }, stop() {} }
    },
  }
  const player = api.createPracticeMetronome(context, beat => beats.push(beat))
  assert.equal(await player.start(60, 2, ['silent', 'weak']), true)
  assert.equal(frequencies.length, 0)
  for (const light of [...lights]) light()
  assert.deepEqual(beats, [0])
  context.currentTime = 1
  for (const tick of intervals) tick()
  assert.deepEqual(frequencies, [880])
  player.update({ bpm: 120, accents: ['strong', 'silent'] })
  context.currentTime = 2
  for (const tick of intervals) tick()
  assert.deepEqual(frequencies, [880, 1320])
  player.stop()
  const elapsed = player.elapsedSeconds
  context.currentTime = 20
  assert.equal(player.elapsedSeconds, elapsed)
  assert.equal(intervals.size, 0)
  player.destroy()
})


test('all five shared SF3 resources decode through WXWebAssembly and produce native sampled audio', async () => {
  const manifest = JSON.parse(readFileSync(new URL('./cloud-assets/manifest.json', import.meta.url), 'utf8'))
  const files = new Map(Object.values(manifest).map(asset => [
    '/local/m3n-tone-' + asset.file.slice('audio/'.length),
    readFileSync(new URL('./cloud-assets/' + asset.file, import.meta.url)),
  ]))
  for (const [tone, asset] of Object.entries(manifest)) {
    assert.deepEqual(readFileSync(new URL('./cloud-assets/' + asset.file, import.meta.url)),
      readFileSync(new URL('../packages/score-renderer/vendor/soundfonts/FluidR3-' + tone + '-q8.sf3', import.meta.url)))
  }
  const api = loadRuntime({
    env: { USER_DATA_PATH: '/local' },
    getFileSystemManager: () => ({
      readFileSync(path) { const value = files.get(path); if (!value) throw new Error('ENOENT'); return Uint8Array.from(value).buffer },
      unlinkSync(path) { files.delete(path) },
    }),
  }, { setInterval: () => 1, clearInterval() {} })
  for (const tone of Object.keys(manifest)) {
    const audio = nativeAudio()
    const player = api.createRealtimePlayer({
      notes: [{ channel: 0, start: 0, end: 1, pitch: 69, velocity: 96 }],
      meters: [{ beat: 0, count: 4, unit: 4 }], tempos: [{ beat: 0, qpm: 120 }], beats: 1,
    }, audio, { onTime() {}, onEnded() {} })
    try {
      assert.equal(await player.play(tone), true)
      let energy = 0
      for (let block = 0; block < 20; block++) for (const samples of audio.render()) {
        assert.ok(samples.every(Number.isFinite), tone)
        energy += samples.reduce((sum, value) => sum + value * value, 0)
      }
      assert.ok(energy > .001, tone)
    } finally { player.destroy() }
  }
})


test('a packaged decoder failure reports an audio error while the library remains usable', async () => {
  const api = loadRuntime({}, { WXWebAssembly: {
    Memory: WebAssembly.Memory, Table: WebAssembly.Table,
    instantiate: async () => { throw new Error('package read failed') },
  } })
  assert.equal(typeof api.searchCatalog, 'function')
  const audio = nativeAudio()
  const player = api.createRealtimePlayer({
    notes: [{ channel: 0, start: 0, end: 1, pitch: 60, velocity: 96 }],
    meters: [{ beat: 0, count: 4, unit: 4 }], tempos: [{ beat: 0, qpm: 120 }], beats: 1,
  }, audio, { onTime() {}, onEnded() {} })
  try { await assert.rejects(player.play('synth'), /音频解码器加载失败/) }
  finally { player.destroy() }
  assert.equal(audio.closes, 1)
})
