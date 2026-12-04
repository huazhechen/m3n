import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createSandbox, testRoot } from './test-sandbox.mjs'
import { testTextMetrics } from './test-font-metrics.mjs'

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true })
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, CustomEvent: dom.window.CustomEvent, MutationObserver: dom.window.MutationObserver,
})
const require = createRequire(import.meta.url)
const simulate = require('miniprogram-simulate')
const compiler = require('miniprogram-compiler')
const exparser = require('miniprogram-exparser')
// The official simulator's built-ins are empty slots; retain native image/slider
// properties so browser snapshots can supply their visual equivalents.
const components = require('j-component')
components.register({ id: 'image', tagName: 'wx-image', properties: { src: String }, template: '<slot/>' })
components.register({ id: 'input', tagName: 'wx-input', properties: { value: String, placeholder: String }, template: '<slot/>' })
components.register({ id: 'slider', tagName: 'wx-slider', properties: { min: Number, max: Number, value: Number }, template: '<slot/>' })
// Exercise the actual WXML compiler, including nested loops and custom components.
const renderTemplate = new Function(compiler.wxmlToJs(testRoot, { maxBuffer: 8 * 1024 * 1024 }))()
const css = compiler.wxssToJs(testRoot)
assert.equal(typeof css, 'string', 'WXSS compilation must succeed')
after(() => dom.window.close())

function renderLibrary(options = {}) {
  const sandbox = createSandbox(testRoot, options)
  const navigation = simulate.load({ ...sandbox.definitions.navigation, template: renderTemplate('components/navigation/index.wxml') })
  const usingComponents = { 'app-navigation': navigation }
  const { data, ...methods } = sandbox.definitions.page
  const page = simulate.render(simulate.load({
    data: structuredClone(data), methods, template: renderTemplate('pages/' + (options.route || 'library') + '/index.wxml'),
    usingComponents,
  }))
  // wx.setData serializes across the native logic/view boundary. Preserve that
  // boundary here: the VM's arrays otherwise fail the simulator's instanceof checks.
  const setData = page.instance.setData.bind(page.instance)
  page.instance.setData = (value, callback) => setData(JSON.parse(JSON.stringify(value)), callback)
  // Native Page instances expose the rendering backend under this reserved name.
  page.instance.renderer = options.renderer || 'webview'
  page.attach(document.body)
  return { page, sandbox }
}

function reader(options = {}) {
  const result = renderLibrary({ ...options, route: 'reader' })
  const drawn = []
  const context = new Proxy({
    globalAlpha: 1,
    font: '10px sans-serif',
    measureText: text => testTextMetrics(text, context.font),
    fillText: text => drawn.push(text),
  }, { get: (target, key) => target[key] ?? ((...args) => {
    assert.ok(args.every(value => typeof value !== 'number' || Number.isFinite(value)), String(key))
  }) })
  const canvas = { getContext: () => context }
  result.page.instance.createSelectorQuery = () => {
    const query = {
      select: () => query, fields: () => query,
      exec: callback => callback(options.canvasFailure ? [] : [{ node: canvas, width: 350 }, { node: canvas }]),
    }
    return query
  }
  return { ...result, drawn, canvas }
}

async function settleReader(page) {
  for (let count = 0; count < 200 && page.instance.data.loading; count++) await simulate.sleep(10)
  await simulate.sleep(0)
  assert.equal(page.instance.data.loading, false, 'reader finishes loading')
}

test('native Page renderer property does not shadow score rendering; legacy APIs still render both notations', async () => {
  const { page, sandbox, drawn, canvas } = reader({ legacy: true })
  try {
    assert.equal(sandbox.loaded.length, 4, 'registration loads no feature module')
    assert.match(page.dom.textContent, /谱间/)
    assert.match(page.dom.textContent, /正在载入和排版/)
    sandbox.context.wx.getWindowInfo = undefined
    sandbox.context.wx.getSystemInfoSync = () => { throw new Error('Device unavailable') }
    page.instance.onLoad({ slug: 'exercise' })
    page.instance.onReady()
    await settleReader(page)
    assert.equal(page.instance.data.error, '')
    assert.equal(page.instance.renderer, 'webview')
    assert.equal(page.dom.querySelector('.reader-title'), null, 'the title is already on the score')
    assert.ok(drawn.includes('画布练习'))
    assert.ok(drawn.includes('甲'))
    assert.ok(canvas.width > 0 && canvas.height > 0)
    assert.ok(page.instance.data.pageCount > 0)
    assert.ok(!sandbox.loaded.some(path => path.endsWith('/shared/runtime.js')), 'reading never starts audio')
    drawn.length = 0
    dispatch(page, '[data-notation="movable"]')
    await settleReader(page)
    assert.equal(page.instance.data.error, '')
    assert.equal(page.instance.data.notation, 'movable')
    assert.ok(drawn.includes('1') && drawn.includes('甲'))
  } finally { page.instance.onUnload(); page.detach() }
})

for (const [name, faults] of [['settings module', { readerModule: 1 }], ['score file', { score: 1 }], ['font', { font: 1 }]]) {
  test(`reader ${name} failure keeps the header and retries through its rendered control`, async () => {
    const { page, drawn } = reader({ faults })
    try {
      page.instance.onLoad({ slug: 'exercise' })
      page.instance.onReady()
      await settleReader(page)
      assert.match(page.dom.textContent, /谱间/)
      assert.ok(page.instance.data.error)
      dispatch(page, '.status .mini-button')
      await settleReader(page)
      assert.equal(page.instance.data.error, '')
      assert.ok(drawn.includes('画布练习'))
    } finally { page.instance.onUnload(); page.detach() }
  })
}

test('inactive native font leaves a visible error and can retry through the normal reader control', async () => {
  const { page, canvas } = reader()
  const context = canvas.getContext('2d')
  context.measureText = () => ({ width: 60 })
  try {
    page.instance.onLoad({ slug: 'exercise' })
    page.instance.onReady()
    await settleReader(page)
    assert.match(page.instance.data.error, /字体未生效/)
    assert.match(page.dom.textContent, /谱间/)
    context.measureText = text => testTextMetrics(text, context.font)
    dispatch(page, '.status .mini-button')
    await settleReader(page)
    assert.equal(page.instance.data.error, '')
    assert.ok(page.instance.data.pageCount > 0)
  } finally { page.instance.onUnload(); page.detach() }
})

test('reader canvas initialization failure leaves visible title and error', async () => {
  const { page } = reader({ canvasFailure: true })
  try {
    page.instance.onLoad({ slug: 'exercise' })
    page.instance.onReady()
    await settleReader(page)
    assert.match(page.dom.textContent, /谱间/)
    assert.match(page.dom.textContent, /无法初始化谱面画布/)
    assert.ok(page.dom.querySelector('.reader-title'))
  } finally { page.instance.onUnload(); page.detach() }
})

test('reader creates its Canvas only after HTTPS fonts are registered', async () => {
  const { page, sandbox } = reader()
  const fontCallbacks = []
  let canvasQueries = 0
  sandbox.context.wx.loadFontFace = options => {
    assert.equal(options.global, true)
    assert.ok(options.source.startsWith('url("https://score.cheesefans.com/fonts/'))
    fontCallbacks.push(options.success)
  }
  const query = page.instance.createSelectorQuery
  page.instance.createSelectorQuery = () => { canvasQueries++; return query() }
  try {
    page.instance.onLoad({ slug: 'exercise' })
    page.instance.onReady()
    assert.equal(page.instance.data.fontsReady, false)
    assert.equal(page.dom.querySelector('.score'), null)
    assert.equal(canvasQueries, 0)
    dispatch(page, '[data-notation="movable"]')
    assert.equal(page.instance.data.notation, 'staff', 'loading controls are inert')
    for (const callback of fontCallbacks) callback()
    await settleReader(page)
    assert.equal(page.instance.data.error, '')
    assert.equal(page.instance.data.fontsReady, true)
    assert.equal(canvasQueries, 1)
    page.instance.layout.pages.push(page.instance.layout.pages[0])
    page.instance.setData({ pageCount: 2 })
    dispatch(page, '.pagination .mini-button:last-child')
    assert.equal(page.instance.data.pageIndex, 1)
    dispatch(page, '.pagination .mini-button:last-child')
    assert.equal(page.instance.data.pageIndex, 1, 'disabled next page is inert')
    dispatch(page, '.pagination .mini-button:first-child')
    assert.equal(page.instance.data.pageIndex, 0)
  } finally { page.instance.onUnload(); page.detach() }
})

function dispatch(page, selector, type = 'tap', detail = {}) {
  const element = page.dom.querySelector(selector)
  assert.ok(element, 'Missing control: ' + selector)
  const event = exparser.Event.create(type, detail, { bubbles: true, capturePhase: true, composed: true })
  if (detail.touches) event.touches = detail.touches
  exparser.Event.dispatchEvent(element.__wxElement, event)
}

async function settle(page) {
  await Promise.allSettled([page.instance.pendingSearch])
  await simulate.sleep(0)
}

test('official WXML renders the home page and handles search, favorites, guide, and navigation', async () => {
  const { page, sandbox } = renderLibrary({ legacy: true })
  try {
    assert.match(page.dom.textContent, /谱间/)
    assert.match(page.dom.textContent, /正在载入曲库/)
    assert.ok(page.dom.querySelector('.search'))
    page.instance.onLoad()
    page.instance.onReady()
    await settle(page)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)
    assert.match(page.dom.textContent, /练习组 A/)
    assert.equal(page.dom.querySelectorAll('.index-button').length, 12)
    page.instance.setData({ indexAvailableHeight: 5 * 18 })
    page.instance.regroup()
    await settle(page)
    assert.equal(page.dom.querySelectorAll('.index-button').length, 5)
    assert.deepEqual(page.instance.data.indexEntries.map(entry => entry.target), ['score-0-0', 'score-0-3', 'score-1-2', 'score-2-0', 'score-2-3'])
    dispatch(page, '.index-button[data-target="score-1-2"]')
    assert.equal(sandbox.scrolls.at(-1).selector, '#score-1-2')
    assert.equal(sandbox.scrolls.at(-1).offsetTop, -page.instance.data.headerHeight)
    dispatch(page, '.letter-index', 'touchstart', { touches: [{ clientY: page.instance.data.headerHeight + 13 }] })
    await settle(page)
    assert.equal(sandbox.scrolls.at(-1).selector, '#score-0-0')
    assert.ok(page.dom.querySelector('.index-preview'))
    dispatch(page, '.letter-index', 'touchmove', { touches: [{ clientY: 2000 }] })
    await settle(page)
    assert.equal(sandbox.scrolls.at(-1).selector, '#score-2-3')
    assert.equal(sandbox.scrolls.at(-1).duration, 0)
    dispatch(page, '.letter-index', 'touchend')
    await settle(page)
    assert.equal(page.dom.querySelector('.index-preview'), null)
    dispatch(page, '.guide .mini-button')
    await settle(page)
    assert.equal(page.dom.querySelector('.guide'), null)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)

    dispatch(page, '.view-toggle')
    await settle(page)
    assert.ok(page.dom.querySelector('.letter-index'))
    assert.equal(page.dom.querySelectorAll('.index-button').length, 3)
    dispatch(page, '.favorite')
    await settle(page)
    assert.match(page.dom.textContent, /收藏/)
    assert.equal(JSON.parse(sandbox.storage.get('m3n:score-favorites')).length, 1)
    dispatch(page, '.search', 'input', { value: 'group-b 2' })
    await settle(page)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 1)
    assert.match(page.dom.textContent, /练习 B 2/)
    dispatch(page, '.score-content')
    await settle(page)
    assert.equal(sandbox.destinations.at(-1), '/pages/reader/index?slug=b1')

  } finally { page.detach() }
})

for (const [name, faults] of [['module', { module: 1 }], ['catalog', { catalog: 1 }]]) {
  test(`a ${name} failure renders an error and recovers through the actual retry control`, async () => {
    const { page } = renderLibrary({ faults })
    try {
      page.instance.onLoad()
      await settle(page)
      assert.match(page.dom.textContent, /谱间/)
      assert.match(page.dom.textContent, /unavailable/i)
      assert.ok(page.dom.querySelector('.search'))
      dispatch(page, '.error')
      await settle(page)
      assert.equal(page.dom.querySelector('.error'), null)
      assert.equal(page.dom.querySelectorAll('.score-row').length, 12)
    } finally { page.detach() }
  })
}

test('unavailable storage and device geometry do not prevent the header or catalog rendering', async () => {
  const { page, sandbox } = renderLibrary({ legacy: true, faults: { storage: true, geometry: true } })
  try {
    sandbox.context.wx.getWindowInfo = undefined
    sandbox.context.wx.getSystemInfoSync = () => { throw new Error('device info unavailable') }
    const navigation = exparser.Element.getMethodCaller(page.dom.querySelector('app-navigation').__wxElement)
    navigation.measure()
    page.instance.onLoad()
    await settle(page)
    assert.match(page.dom.textContent, /谱间/)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)
    dispatch(page, '.favorite')
    await settle(page)
    assert.match(page.dom.textContent, /收藏暂存/)
  } finally { page.detach() }
})

test('alphabetical index keeps every letter and favorites, fits short screens and drags by actual cell height', async () => {
  const scores = Array.from({ length: 26 }, (_, letter) => Array.from({ length: 2 }, (_, item) => ({
    slug: `exercise-${letter}-${item}`, title: `练习 ${String.fromCharCode(65 + letter)} ${item}`,
    titleSortKey: `${String.fromCharCode(97 + letter)}${item}`, searchText: '练习',
    category: { id: 'exercise', title: '练习', order: 0, itemOrder: letter * 2 + item },
  }))).flat()
  const { page, sandbox } = renderLibrary({ scores })
  const browser = await chromium.launch({ headless: true })
  try {
    page.instance.onLoad()
    await settle(page)
    page.instance.toggleFavorite({ currentTarget: { dataset: { slug: scores[0].slug } } })
    page.instance.toggleView()
    await settle(page)
    for (const height of [844, 640]) {
      sandbox.context.wx.getWindowInfo = () => ({ windowHeight: height, screenHeight: height, safeArea: { bottom: height - 20 } })
      page.instance.createSelectorQuery = () => {
        const query = { select: () => query, boundingClientRect: callback => { callback({ height: 140 }); return query }, exec() {} }
        return query
      }
      page.instance.measureHeader()
      await settle(page)
      const entries = page.instance.data.indexEntries
      assert.deepEqual(entries.map(entry => entry.label), ['★', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
      assert.equal(entries[0].target, 'group-0')
      assert.ok(page.instance.data.indexItemHeight <= 18)
      assert.ok(entries.length * page.instance.data.indexItemHeight <= page.instance.data.indexAvailableHeight + .01)
      dispatch(page, '.index-button[data-target="group-0"]')
      assert.equal(sandbox.scrolls.at(-1).selector, '#group-0')
      dispatch(page, '.letter-index', 'touchstart', { touches: [{ clientY: 152 + 5.5 * page.instance.data.indexItemHeight }] })
      assert.equal(sandbox.scrolls.at(-1).selector, '#group-5')
      dispatch(page, '.letter-index', 'touchmove', { touches: [{ clientY: height }] })
      assert.equal(sandbox.scrolls.at(-1).selector, '#group-26')
      dispatch(page, '.letter-index', 'touchend')
      await settle(page)
      document.head.innerHTML = ''
      Object.defineProperty(dom.window.screen, 'width', { configurable: true, value: 390 })
      const stylesheet = new Function('window', 'document', 'navigator', css)(dom.window, document, dom.window.navigator)
      for (const file of ['app.wxss', 'components/navigation/index.wxss', 'pages/library/index.wxss']) stylesheet(file)('')
      const tab = await browser.newPage({ viewport: { width: 390, height }, isMobile: true, hasTouch: true })
      try {
          await tab.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}wx-view,app-navigation{display:block}</style>' + document.head.innerHTML + page.dom.outerHTML)
        await tab.locator('.library-header').evaluate(node => { node.style.height = '140px' })
        // Native IDs are selector metadata; the simulator omits them from its HTML DOM.
        assert.match(readFileSync(resolve(testRoot, 'pages/library/index.wxml'), 'utf8'), /class="group-heading" id="group-\{\{groupIndex\}\}"/)
        await tab.locator('.group-heading').evaluateAll(nodes => nodes.forEach((node, index) => { node.id = 'group-' + index }))
        const cells = await tab.locator('.index-button').evaluateAll(nodes => nodes.map(node => {
          const rect = node.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, height: rect.height, label: node.textContent }
        }))
        assert.equal(cells.length, 27)
        for (let index = 0; index < cells.length; index++) {
          assert.ok(Math.abs(cells[index].height - page.instance.data.indexItemHeight) < .1)
          assert.ok(cells[index].bottom <= height - 44 + .1, 'every letter fits above the bottom safe area')
          if (index) assert.ok(Math.abs(cells[index].top - cells[index - 1].bottom) < .1)
        }
        for (const target of ['group-0', 'group-13', 'group-26']) {
          page.instance.jumpToScore({ currentTarget: { dataset: { target } } })
          const command = sandbox.scrolls.at(-1)
          assert.equal(command.duration, 0, 'index jumps immediately without a second tap animation')
          await tab.evaluate(({ selector, offsetTop }) => {
            const target = window.document.querySelector(selector)
            window.scrollTo(0, window.scrollY + target.getBoundingClientRect().top + offsetTop)
          }, command)
          assert.ok(await tab.evaluate(selector => {
            const heading = window.document.querySelector(selector).getBoundingClientRect()
            const header = window.document.querySelector('.library-header').getBoundingClientRect()
            return Math.abs(heading.top - header.bottom) < 1
          }, command.selector), target + ' aligns its heading to the visible top, including the final group')
        }
        mkdirSync(resolve('.tmp/miniprogram-visual'), { recursive: true })
        await tab.screenshot({ path: resolve(`.tmp/miniprogram-visual/alphabetical-390-${height}.png`) })
      } finally { await tab.close() }
    }
    page.instance.toggleView()
    assert.equal(page.instance.data.indexItemHeight, 18)
    assert.equal(page.instance.data.indexEntries[0].label, '★', 'category sampling preserves favorites')
    assert.equal(page.instance.data.indexEntries[0].target, 'group-0')
    assert.equal(page.instance.data.indexEntries.length, page.instance.data.indexCapacity)
    assert.equal(page.instance.data.indexCapacity, Math.floor(page.instance.data.indexAvailableHeight / 18), 'sampling capacity uses compact spacing')
    page.instance.toggleFavorite({ currentTarget: { dataset: { slug: scores[0].slug } } })
    page.instance.toggleView()
    assert.deepEqual(page.instance.data.indexEntries.map(entry => entry.label), [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
  } finally { page.detach(); await browser.close() }
})

test('reader exports its full score and preserves a local PNG for saving', async () => {
  const { page, sandbox } = reader()
  const exported = [], previews = [], saved = []
  sandbox.context.wx.canvasToTempFilePath = options => { exported.push(options); options.success({ tempFilePath: 'wxfile://score.png' }) }
  sandbox.context.wx.previewImage = options => previews.push(options.urls)
  sandbox.context.wx.saveImageToPhotosAlbum = options => { saved.push(options.filePath); options.success() }
  sandbox.context.wx.showToast = () => {}
  try {
    page.instance.onLoad({ slug: 'exercise' }); page.instance.onReady(); await settleReader(page)
    await page.instance.exportPng()
    assert.equal(exported.length, 1)
    assert.ok(exported[0].width > 0 && exported[0].height > 0)
    assert.equal(previews[0][0], 'wxfile://score.png')
    assert.equal(page.instance.data.exporting, false)
    page.instance.savePng()
    assert.deepEqual(saved, ['wxfile://score.png'])
  } finally { page.instance.onUnload(); page.detach() }
})

test('direct tool navigation and reading settings work without a More menu or network probe', async () => {
  for (const route of ['library', 'reader']) {
    const { page, sandbox } = route === 'reader' ? reader() : renderLibrary()
    sandbox.context.wx.request = () => assert.fail('built-in content must not make a request')
    sandbox.context.wx.downloadFile = () => assert.fail('built-in content must not download')
    try {
      sandbox.definitions.app.onLaunch()
      page.instance.onLoad(route === 'reader' ? { slug: 'exercise' } : undefined)
      if (route === 'reader') { page.instance.onReady(); await settleReader(page) }
      else await settle(page)
      assert.equal(page.dom.querySelector('.nav-more'), null)
      assert.doesNotMatch(page.dom.textContent, /检查网络|request/)
      if (route === 'library') {
        assert.equal(page.dom.querySelectorAll('.section-tab').length, 3)
        dispatch(page, '[data-section="metronome"]')
        dispatch(page, '[data-section="scales"]')
        assert.deepEqual(sandbox.destinations, ['/pages/metronome/index', '/pages/scales/index'])
      } else {
        assert.equal(page.dom.querySelector('.reading-sheet'), null)
        dispatch(page, '.reading-action:nth-child(2)')
        assert.ok(page.dom.querySelector('.reading-sheet'))
        assert.match(page.dom.textContent, /导出 PNG/)
        dispatch(page, '[data-setting="dynamicsEnabled"]')
        assert.equal(page.instance.data.dynamicsEnabled, false)
        dispatch(page, '[data-paged="false"]')
        await settleReader(page)
        assert.equal(page.instance.data.paged, false)
        dispatch(page, '.sheet-close')
        assert.equal(page.dom.querySelector('.reading-sheet'), null)
        dispatch(page, '.reading-action:last-child')
        assert.equal(page.instance.data.immersive, true)
        dispatch(page, '.exit-immersive')
        assert.equal(page.instance.data.immersive, false)
        dispatch(page, '.settings-button')
        dispatch(page, '.playback-options .mini-button:nth-child(2)')
        assert.equal(page.dom.querySelectorAll('.tone-option').length, 6)
        dispatch(page, '.tone-option[data-index="0"]')
        assert.equal(page.instance.data.toneIndex, 0)
        assert.equal(page.instance.data.toneOptions, false)
        dispatch(page, '.playback-options .mini-button:first-child')
        assert.ok(page.dom.querySelector('.transpose-options'))
        page.instance.changeTranspose({ detail: { value: 3 } })
        dispatch(page, '.transpose-options .speed-reset')
        assert.equal(page.instance.data.transpose, 0)
        dispatch(page, '.panel-close')
        assert.equal(page.instance.data.playbackSettings, false)
      }
    } finally { page.instance.onUnload?.(); page.detach() }
  }
})

test('practice tools render real controls and update from user actions', async () => {
  for (const route of ['metronome', 'scales']) {
    const { page } = renderLibrary({ route, globals: { WXWebAssembly: {
      Memory: WebAssembly.Memory, Table: WebAssembly.Table,
      instantiate: (file, imports) => WebAssembly.instantiate(readFileSync(resolve(testRoot, file)), imports),
    } } })
    try {
      page.instance.onLoad()
      await simulate.sleep(0)
      assert.match(page.dom.textContent, route === 'metronome' ? /节拍器/ : /音阶/)
      if (route === 'metronome') {
        dispatch(page, '[data-step="1"]')
        assert.equal(page.instance.data.bpm, 61)
        dispatch(page, '[data-beats="3"]')
        assert.equal(page.instance.data.beats, 3)
        assert.equal(page.instance.data.accents.length, 3)
      } else {
        const before = JSON.stringify(page.instance.data.layout)
        page.instance.changeTuning({ detail: { value: 1 } })
        assert.notEqual(JSON.stringify(page.instance.data.layout), before)
        assert.ok(page.instance.data.notes.length >= 7)
      }
    } finally { page.instance.onUnload?.(); page.detach() }
  }
})

test('compiled native styles keep navigation and controls within mobile widths; real Canvas draws both notations', async () => {
  const browser = await chromium.launch({ headless: true })
  const output = resolve('.tmp/miniprogram-visual')
  mkdirSync(output, { recursive: true })
  try {
    for (const width of [320, 390, 768]) {
      for (const route of ['library', 'reader', 'metronome', 'scales']) {
        const { page, sandbox } = route === 'reader' ? reader() : renderLibrary({ route, globals: { WXWebAssembly: {
          Memory: WebAssembly.Memory, Table: WebAssembly.Table,
          instantiate: (file, imports) => WebAssembly.instantiate(readFileSync(resolve(testRoot, file)), imports),
        } } })
        if (route === 'library') sandbox.scores.forEach((score, index) => Object.assign(score, {
          keySignature: 'C', timeSignature: '4/4', tempo: 120, hasLyrics: true, hasBass: true,
          composer: index % 2 ? '合成练习的作者说明，用于检查长文本不会撑开卡片' : '',
        }))
        const tab = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
        try {
          const statusTop = width === 320 ? 44 : 24
          sandbox.context.wx.getWindowInfo = () => ({ statusBarHeight: statusTop, windowWidth: width })
          sandbox.context.wx.getMenuButtonBoundingClientRect = () => ({ top: statusTop + 6, bottom: statusTop + 38, left: width - 100 })
          const navigation = exparser.Element.getMethodCaller(page.dom.querySelector('app-navigation').__wxElement)
          navigation.measure()
          page.instance.onLoad(route === 'reader' ? { slug: 'exercise' } : undefined)
          if (route === 'library') await settle(page)
          else if (route === 'reader') { page.instance.onReady(); await settleReader(page); page.instance.setData({ pageCount: 2 }) }
          else await simulate.sleep(0)
          document.head.innerHTML = ''
          Object.defineProperty(dom.window.screen, 'width', { configurable: true, value: width })
          const stylesheet = new Function('window', 'document', 'navigator', css)(dom.window, document, dom.window.navigator)
          for (const file of ['app.wxss', 'components/navigation/index.wxss', `pages/${route}/index.wxss`]) {
            const apply = stylesheet(file)
            assert.equal(typeof apply, 'function', 'compiled CSS must include ' + file)
            apply('')
          }
          // Native elements supply these base display/button rules in WeChat.
          // The audit applies the official compiled project CSS above them.
          const baseline = 'body{margin:0;background:#f6f4ef;color:#172a23;font-family:sans-serif}wx-view,app-navigation,wx-scroll-view{display:block}wx-button{display:block;width:184px;margin:0 auto;padding:0 14px;box-sizing:border-box;line-height:2.55555556;font-size:18px;text-align:center;background:#f8f8f8;border-radius:5px}wx-scroll-view{overflow-y:auto}wx-image{display:inline-block}wx-input{display:block}wx-canvas{display:block}input[type=range]{accent-color:#255647;height:20px;padding:0}'
          for (const node of page.dom.querySelectorAll('wx-image')) {
            const { src } = exparser.Element.getMethodCaller(node.__wxElement).data
            assert.ok(src, 'every rendered image has a source')
            node.setAttribute('src', src)
          }
          for (const node of page.dom.querySelectorAll('wx-input,wx-slider')) {
            const data = exparser.Element.getMethodCaller(node.__wxElement).data
            for (const [name, value] of Object.entries(data)) node.setAttribute(name, String(value))
          }
          const markup = page.dom.outerHTML.replace(/src="\/pages\/library\/brand-icon.png"/g,
            'src="data:image/png;base64,' + readFileSync(resolve(testRoot, 'pages/library/brand-icon.png')).toString('base64') + '"')
             .replace(/src="\/icons\/([^"]+)"/g, (_match, file) => 'src="data:image/png;base64,' + readFileSync(resolve(testRoot, 'icons', file)).toString('base64') + '"')
            .replace(/<wx-image\b/g, '<img').replace(/<\/wx-image>/g, '')
            .replace(/<wx-slider([^>]*)><\/wx-slider>/g, '<input type="range"$1 aria-label="播放位置"/>')
            .replace(/<wx-input([^>]*)><\/wx-input>/g, '<input type="text"$1/>')
          const capsule = '<div class="native-capsule" style="position:fixed;z-index:100;top:' + (statusTop + 6) + 'px;right:7px;width:87px;height:32px;box-sizing:border-box;border:1px solid #ccc;border-radius:18px;display:flex;align-items:center;justify-content:center;gap:12px;font:16px sans-serif;background:#f5f6f0"><span>•••</span><span style="border-left:1px solid #ccc;padding-left:10px">⊙</span></div>'
          await tab.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + baseline + '</style>' + document.head.innerHTML + markup + capsule)
          await tab.locator('.brand').evaluate((node, src) => { node.src = src }, 'data:image/png;base64,' + readFileSync(resolve(testRoot, 'pages/library/brand-icon.png')).toString('base64'))
          const boxes = await tab.evaluate(() => {
            const box = selector => {
              const node = document.querySelector(selector), rect = node.getBoundingClientRect()
              return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom }
            }
            return { home: box('.home'), bar: box('.bar'),
              controls: [...document.querySelectorAll('.reading-action,.view-toggle')].map(node => {
                const rect = node.getBoundingClientRect()
                return { x: rect.x, right: rect.right, height: rect.height }
              }), scrollWidth: document.documentElement.scrollWidth }
          })
          assert.equal(boxes.home.height, 44)
          const build = sandbox.load('shared/build-info.js')
          assert.equal(await tab.locator('.build-hash').textContent(), build.hash)
          assert.ok(await tab.locator('.build-hash').evaluate((node, width) => node.getBoundingClientRect().right <= width - 100, width), 'build hash avoids the native capsule')
          assert.equal(await tab.locator('wx-button').count(), 0, 'browsing controls must not inherit the native button theme')
          assert.ok(boxes.home.right <= width - 100, 'header avoids native capsule')
          assert.ok(boxes.home.bottom <= boxes.bar.bottom)
          assert.ok(boxes.scrollWidth <= width)
          for (const control of boxes.controls) {
            assert.ok(control.height >= 44 && control.height <= 48)
            assert.ok(control.x >= 0 && control.right <= width)
            assert.ok(control.right - control.x <= Math.max(100, (width - 32) / 3 + 1), 'controls fit the three-column action bar')
          }
          assert.ok(await tab.evaluate(() => {
            const capsule = document.querySelector('.native-capsule').getBoundingClientRect()
            const overlaps = rect => rect.left < capsule.right && rect.right > capsule.left && rect.top < capsule.bottom && rect.bottom > capsule.top
            return [...document.querySelectorAll('.home,.build-hash,.section-tab,.reading-action')].every(node => !overlaps(node.getBoundingClientRect()))
          }), route + ' leaves native capsule unobstructed')
          assert.equal(await tab.locator('.nav-more,.nav-menu').count(), 0)
          if (route !== 'reader') {
            assert.equal(await tab.locator('.section-tab').count(), 3)
            assert.ok(await tab.evaluate(() => {
              const bar = document.querySelector('.bar').getBoundingClientRect()
              return [...document.querySelectorAll('.section-tab')].every(node => {
                const rect = node.getBoundingClientRect()
                return rect.top >= bar.bottom && rect.height >= 44
              })
            }), 'tools live in their own row below the native header')
          }
          if (route === 'reader') assert.ok(await tab.evaluate(() => {
            return ['.pagination'].every(selector => {
              const controls = [...document.querySelectorAll(selector + ' .mini-button')].map(node => node.getBoundingClientRect())
              return controls.length === 2 && Math.abs(controls[0].y - controls[1].y) < 1 && controls.every(box => box.width < 100)
            })
          }), 'pagination controls stay in a compact horizontal row')
          if (route === 'library') {
            assert.ok(await tab.evaluate(() => [...document.querySelectorAll('.favorite')].every(node => {
              const star = node.getBoundingClientRect(), card = node.closest('.score-row').getBoundingClientRect()
              return star.width === 44 && star.height === 44 && Math.abs(star.right - (card.right - 3)) < 1 && Math.abs(star.y - (card.y + 3)) < 1
            })), 'favorite hit targets stay in the upper right corner')
            assert.ok(await tab.evaluate(() => {
              const rail = document.querySelector('.letter-index').getBoundingClientRect()
              return [...document.querySelectorAll('.guide,.score-row')].every(node => node.getBoundingClientRect().right <= rail.x)
            }), 'index rail does not cover the introduction or scores')
            assert.ok(await tab.evaluate(() => [...document.querySelectorAll('.score-row')].every(node => {
              const box = node.getBoundingClientRect(), style = getComputedStyle(node)
              const content = [...node.querySelectorAll('.score-title,.score-tag')].map(child => child.getBoundingClientRect())
              return box.height >= 80 && box.height <= 180 && style.backgroundColor === 'rgb(255, 255, 255)' && style.borderTopWidth === '1px'
                && content.every(child => child.y >= box.y && child.bottom <= box.bottom && child.right <= box.right)
            })), 'compact bordered cards contain full metadata and optional author text')
            const rows = await tab.locator('.score-row').evaluateAll(nodes => nodes.map(node => ({
              title: node.querySelector('.score-title').textContent,
              tags: [...node.querySelectorAll('.score-tag')].map(tag => tag.textContent),
              author: node.querySelector('.score-subtitle')?.textContent,
            })))
            const reference = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true })
            try {
              const webCss = readFileSync(resolve('src/index.css'), 'utf8').replace(/@import '([^']+)';/g,
                (_match, file) => readFileSync(resolve('src', file), 'utf8'))
              await reference.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + webCss + '</style><main class="score-library-page"><div class="score-library has-letter-index"><div class="library-groups"><div class="score-list"></div></div></div></main>')
              await reference.evaluate(rows => {
                const list = document.querySelector('.score-list')
                for (const row of rows) {
                  const card = document.createElement('div'); card.className = 'score-card'
                  const link = document.createElement('a'); link.className = 'score-card-content'
                  const body = document.createElement('div')
                  const title = document.createElement('h3'); title.textContent = row.title
                  const tags = document.createElement('div'); tags.className = 'score-notation-tags'
                  for (const text of row.tags) { const tag = document.createElement('span'); tag.className = 'score-tag'; tag.textContent = text; tags.append(tag) }
                  body.append(title, tags); link.append(body)
                  if (row.author) { const footer = document.createElement('div'); footer.className = 'score-card-footer'; footer.textContent = row.author; link.append(footer) }
                  card.append(link); list.append(card)
                }
              }, rows)
              const measure = ({ card, title, tags, tag, footer }) => [...document.querySelectorAll(card)].map(node => {
                const box = node.getBoundingClientRect()
                const styles = selector => { const s = getComputedStyle(node.querySelector(selector)); return [s.fontSize, s.lineHeight, s.fontWeight, s.color, s.backgroundColor, s.borderRadius, s.padding] }
                return { width: box.width, height: box.height, title: styles(title), tags: styles(tags), tag: styles(tag), footer: node.querySelector(footer) ? getComputedStyle(node.querySelector(footer)).display : 'none' }
              })
              const actual = await tab.evaluate(measure, { card: '.score-row', title: '.score-title', tags: '.score-tags', tag: '.score-tag', footer: '.score-subtitle' })
              const expected = await reference.evaluate(measure, { card: '.score-card', title: 'h3', tags: '.score-notation-tags', tag: '.score-tag', footer: '.score-card-footer' })
              for (let index = 0; index < actual.length; index++) {
                assert.ok(Math.abs(actual[index].width - expected[index].width) < .1, 'card width matches the mobile website')
                assert.ok(Math.abs(actual[index].height - expected[index].height) < .1, 'card height matches the mobile website')
                for (const property of ['title', 'tags', 'tag', 'footer']) assert.deepEqual(actual[index][property], expected[index][property], property + ' matches the mobile website')
              }
              await reference.screenshot({ path: resolve(output, `library-web-reference-${width}.png`), fullPage: true })
            } finally { await reference.close() }
            assert.ok(await tab.evaluate(() => {
              const rail = document.querySelector('.letter-index').getBoundingClientRect()
              const entries = [...document.querySelectorAll('.index-button')].map(node => node.getBoundingClientRect())
              return entries.every((box, index) => box.height === 18 && box.y >= rail.y && box.bottom <= innerHeight - 24 && (!index || Math.abs(box.y - entries[index - 1].bottom) < 1))
            }), 'index cells stay within the viewport with no extra native button spacing')
          }
          assert.ok(await tab.evaluate(() => [...document.querySelectorAll('.mini-button,.nav-button')].every(node => {
            // The official simulator omits aria attributes from its DOM.
            if (!node.querySelector('.button-label')) return true
            if (node.tagName !== 'WX-VIEW') return false
            const range = document.createRange()
            range.selectNodeContents(node.querySelector('.button-label'))
            const text = range.getBoundingClientRect(), box = node.getBoundingClientRect()
            return Math.abs(text.y + text.height / 2 - box.y - box.height / 2) <= 3
          })), 'button labels are vertically centered')
          if (route === 'reader') {
            const score = JSON.stringify(structuredClone(page.instance.document), (_key, value) =>
              value instanceof Map ? { $map: [...value] } : value instanceof Set ? { $set: [...value] } : value)
            await tab.route('https://score.cheesefans.com/fonts/**', async route => {
              const name = new URL(route.request().url()).pathname.split('/').pop()
              assert.ok(['Bravura.ttf', 'BarlowSemiCondensed-Medium.ttf'].includes(name))
              await route.fulfill({ contentType: 'font/ttf', headers: { 'Access-Control-Allow-Origin': '*' },
                body: readFileSync(resolve('packages/numbered-notation/src/font-assets', name)) })
            })
            await tab.evaluate(() => {
              window.wx = { loadFontFace({ family, source, desc, success, fail }) {
                const font = new FontFace(family, source, desc)
                font.load().then(() => { document.fonts.add(font); success() }, fail)
              } }
              window.module = { exports: {} }
            })
            // Match CommonJS module isolation; global script variables from separate bundles collide.
            await tab.addScriptTag({ content: '(function(module, require){' + readFileSync(resolve(testRoot, 'shared/fonts.js'), 'utf8') + '\n})(window.module, window.require)' })
            await tab.evaluate(() => {
              const fonts = window.module.exports
              window.require = name => { if (name !== '../../shared/fonts') throw new Error('Unexpected module: ' + name); return fonts }
              window.module = { exports: {} }
            })
            await tab.addScriptTag({ content: '(function(module, require){' + readFileSync(resolve(testRoot, 'pages/reader/rendering.js'), 'utf8') + '\n})(window.module, window.require)' })
            for (const notation of ['staff', 'movable']) {
              const result = await tab.evaluate(async ({ score, notation }) => {
                const document = JSON.parse(score, (_key, value) => value?.$map ? new Map(value.$map) : value?.$set ? new Set(value.$set) : value)
                const api = window.module.exports
                await api.registerMiniFonts()
                const host = window.document.querySelector('.score')
                host.classList.remove('concealed')
                host.style.height = 'auto'
                const canvas = window.document.createElement('canvas')
                host.replaceChildren(canvas)
                const layout = await api.layoutMiniScore(document, notation, canvas.getContext('2d'))
                const page = layout.pages[0]
                const glyphs = []
                const ctx = canvas.getContext('2d')
                const fillText = ctx.fillText.bind(ctx)
                ctx.fillText = (...args) => {
                  if (/[\ue000-\uf8ff]/u.test(args[0])) glyphs.push({ text: args[0], font: ctx.font, width: ctx.measureText(args[0]).width })
                  fillText(...args)
                }
                const size = api.scoreImageSize(page, host.clientWidth * 2)
                canvas.width = size.width; canvas.height = size.height
                canvas.style.width = '100%'
                api.drawScorePage(canvas.getContext('2d'), page, size.width, size.height)
                const pixels = canvas.getContext('2d').getImageData(0, 0, size.width, size.height).data
                let ink = 0
                for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 160 && pixels[i + 3]) ink++
                return { ink, pages: layout.pages.length, glyphs }
              }, { score, notation })
              if (notation === 'staff') {
                assert.ok(result.glyphs.some(glyph => glyph.text === '\ue050'), 'staff draws its clef')
                assert.equal(result.glyphs.filter(glyph => glyph.text === '\ue0a4').length, 8, 'staff draws every synthetic notehead')
                for (const glyph of result.glyphs) assert.ok(Math.abs(glyph.width - testTextMetrics(glyph.text, glyph.font).width) < 1, 'drawn music glyph uses the bundled font')
              }
              assert.ok(result.ink > 100, notation + ' renders visible ink with real Canvas and fonts')
              await tab.screenshot({ path: resolve(output, `${route}-${notation}-${width}.png`), fullPage: true })
            }
            page.instance.togglePlaybackSettings()
            page.instance.toggleToneOptions()
            await simulate.sleep(0)
            for (const node of page.dom.querySelectorAll('wx-image')) {
              const { src } = exparser.Element.getMethodCaller(node.__wxElement).data
              node.setAttribute('src', 'data:image/png;base64,' + readFileSync(resolve(testRoot, src.slice(1))).toString('base64'))
            }
            const playback = page.dom.querySelector('.playback-settings').outerHTML.replace(/<wx-image\b/g, '<img').replace(/<\/wx-image>/g, '')
              .replace(/<wx-slider([^>]*)><\/wx-slider>/g, '<input type="range"$1/>')
            await tab.evaluate(html => document.querySelector('.transport').insertAdjacentHTML('beforeend', html), playback)
            assert.ok(await tab.evaluate(() => {
              const rect = document.querySelector('.playback-settings').getBoundingClientRect()
              return rect.left >= 0 && rect.right <= innerWidth && rect.top > 100 && rect.bottom <= innerHeight
                && document.querySelectorAll('.tone-option').length === 6
                && [...document.querySelectorAll('.tone-option')].every(node => node.getBoundingClientRect().height >= 44)
            }), 'web-style playback popover and all six tones fit the viewport')
            await tab.screenshot({ path: resolve(output, `reader-playback-${width}.png`) })
            await tab.evaluate(() => { window.module = { exports: {} } })
            await tab.addScriptTag({ content: '(function(module){' + readFileSync(resolve(testRoot, 'shared/reader-settings.js'), 'utf8') + '\n})(window.module)' })
            const fifthsInk = await tab.evaluate(() => {
              const panel = document.querySelector('.playback-settings')
              panel.querySelector('.tone-options').remove()
              const canvas = document.createElement('canvas')
              canvas.style.width = '100%'; canvas.width = 360; canvas.height = 360; panel.append(canvas)
              window.module.exports.drawFifths(canvas.getContext('2d'), 'C', 7, 360)
              const pixels = canvas.getContext('2d').getImageData(0, 0, 360, 360).data
              let ink = 0
              for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] && pixels[i] < 100) ink++
              return ink
            })
            assert.ok(fifthsInk > 500, 'native fifths selection paints both rings and the selected key')
            await tab.screenshot({ path: resolve(output, `reader-fifths-${width}.png`) })
            await tab.evaluate(() => document.querySelector('.playback-settings').remove())
            page.instance.toggleToneOptions()
            page.instance.togglePlaybackSettings()
            // Open the actual WXML sheet, then audit its compiled layout in the browser.
            page.instance.toggleReadingSettings()
            await simulate.sleep(0)
            for (const node of page.dom.querySelectorAll('wx-image')) {
              const { src } = exparser.Element.getMethodCaller(node.__wxElement).data
              node.setAttribute('src', 'data:image/png;base64,' + readFileSync(resolve(testRoot, src.slice(1))).toString('base64'))
            }
            const sheet = page.dom.querySelector('.reading-sheet').outerHTML.replace(/<wx-image\b/g, '<img').replace(/<\/wx-image>/g, '')
            await tab.evaluate(html => document.body.insertAdjacentHTML('beforeend', '<div class="sheet-backdrop"></div>' + html), sheet)
            assert.ok(await tab.evaluate(() => {
              const rect = document.querySelector('.reading-sheet').getBoundingClientRect()
              return rect.left >= 0 && rect.right <= innerWidth && rect.top > 62 && rect.bottom <= innerHeight
                && [...document.querySelectorAll('.reading-option,.mode-option,.export-action,.sheet-close')].every(node => {
                  const box = node.getBoundingClientRect()
                  return box.width >= 44 && box.height >= 44 && box.left >= rect.left && box.right <= rect.right && box.bottom <= rect.bottom
                })
            }), 'reading settings and export remain usable on a small screen')
            await tab.screenshot({ path: resolve(output, `reader-settings-${width}.png`) })
            if (width === 320) {
              await tab.setViewportSize({ width, height: 390 })
              assert.ok(await tab.evaluate(() => {
                const panel = document.querySelector('.reading-sheet').getBoundingClientRect()
                const body = document.querySelector('.sheet-body').getBoundingClientRect()
                const capsule = document.querySelector('.native-capsule').getBoundingClientRect()
                return panel.top >= capsule.bottom && body.height > 0 && panel.bottom <= innerHeight
              }), 'short-screen settings scroll within the safe area')
              await tab.locator('.sheet-body').evaluate(node => { node.scrollTop = node.scrollHeight })
              assert.ok(await tab.locator('.export-action').evaluate(node => {
                const rect = node.getBoundingClientRect()
                const body = document.querySelector('.sheet-body').getBoundingClientRect()
                return rect.top >= body.top && rect.bottom <= body.bottom
              }), 'export remains reachable by scrolling on a short screen')
              await tab.screenshot({ path: resolve(output, 'reader-settings-short.png') })
            }
          } else {
            if (route === 'scales') {
              assert.equal(await tab.locator('.tuning-option').count(), 4)
              assert.equal(await tab.locator('.key-option').count(), 12)
              assert.equal(await tab.locator('.holes,.note-row,.transition').count(), 0)
              await tab.evaluate(() => { window.module = { exports: {} } })
              await tab.addScriptTag({ content: '(function(module){' + readFileSync(resolve(testRoot, 'shared/scales.js'), 'utf8') + '\n})(window.module)' })
              const canvasResult = await tab.evaluate(() => {
                const host = document.querySelector('.harmonica-diagram'), width = host.clientWidth
                const canvas = document.createElement('canvas')
                canvas.width = width * 2; canvas.height = width * 312 / 618 * 2
                canvas.style.width = '100%'; canvas.style.height = '100%'; host.replaceChildren(canvas)
                const context = canvas.getContext('2d'); context.scale(2, 2)
                window.module.exports.drawHarmonicaDiagram(context, 0, 'standard', width)
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
                let ink = 0
                for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] && pixels[i] < 180) ink++
                const cells = [...document.querySelectorAll('.key-option')].map(node => node.getBoundingClientRect())
                return { ink, columns: cells.filter(rect => rect.y === cells[0].y).length }
              })
              assert.ok(canvasResult.ink > 500, 'native harmonica diagram draws tiles, holes and fingering curves')
              assert.equal(canvasResult.columns, width <= 720 ? 6 : 12)
              const reference = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true })
              try {
                const css = readFileSync(resolve('src/styles/base.css'), 'utf8') + readFileSync(resolve('src/styles/tools.css'), 'utf8')
                await reference.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style><main class="tools-page scales-page"><section class="scale-tool"><header class="scale-tool-heading"><h2>半音阶口琴·音阶</h2><div class="scale-tuning-picker">' + ['标准','C6','减音阶','全吹吸'].map(label => '<button>' + label + '</button>').join('') + '</div></header><div class="scale-key-picker">' + Array.from({length:12}, () => '<button>C<span>53 分</span></button>').join('') + '</div></section></main>')
                const sizes = ({ title, tuning, key }) => {
                  const style = selector => { const node = document.querySelector(selector), css = getComputedStyle(node); return { fontSize:css.fontSize, padding:css.padding, borderRadius:css.borderRadius } }
                  return { panel:style('.scale-tool'), title:style(title), tuning:style(tuning), key:style(key) }
                }
                const native = await tab.evaluate(sizes, {title:'.tool-title',tuning:'.tuning-option',key:'.key-option'})
                const web = await reference.evaluate(sizes, {title:'.scale-tool h2',tuning:'.scale-tuning-picker button',key:'.scale-key-picker button'})
                assert.deepEqual(native, web, 'scale panel and controls use the web font sizes, padding and radii')
              } finally { await reference.close() }
            }
            await tab.screenshot({ path: resolve(output, `${route}-${width}.png`), fullPage: true })
          }
        } finally { page.instance.onUnload?.(); page.detach(); await tab.close() }
      }
    }
  } finally { await browser.close() }
})
