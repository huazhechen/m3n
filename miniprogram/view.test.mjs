import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { createSandbox, testRoot } from './test-sandbox.mjs'

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true })
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, CustomEvent: dom.window.CustomEvent, MutationObserver: dom.window.MutationObserver,
})
const require = createRequire(import.meta.url)
const simulate = require('miniprogram-simulate')
const compiler = require('miniprogram-compiler')
const exparser = require('miniprogram-exparser')
// Exercise the actual WXML compiler, including nested loops and custom components.
const renderTemplate = new Function(compiler.wxmlToJs(testRoot, { maxBuffer: 8 * 1024 * 1024 }))()
const css = compiler.wxssToJs(testRoot)
assert.equal(typeof css, 'string', 'WXSS compilation must succeed')
after(() => dom.window.close())

function renderLibrary(options = {}) {
  const sandbox = createSandbox(testRoot, options)
  const navigation = simulate.load({ ...sandbox.definitions.navigation, template: renderTemplate('components/navigation/index.wxml') })
  const { data, ...methods } = sandbox.definitions.page
  const page = simulate.render(simulate.load({
    data: structuredClone(data), methods, template: renderTemplate('pages/library/index.wxml'),
    usingComponents: { 'app-navigation': navigation },
  }))
  // wx.setData serializes across the native logic/view boundary. Preserve that
  // boundary here: the VM's arrays otherwise fail the simulator's instanceof checks.
  const setData = page.instance.setData.bind(page.instance)
  page.instance.setData = (value, callback) => setData(JSON.parse(JSON.stringify(value)), callback)
  page.attach(document.body)
  return { page, sandbox }
}

function dispatch(page, selector, type = 'tap', detail = {}) {
  const element = page.dom.querySelector(selector)
  assert.ok(element, 'Missing control: ' + selector)
  exparser.Event.dispatchEvent(element.__wxElement, exparser.Event.create(type, detail, { bubbles: true, capturePhase: true, composed: true }))
}

async function settle(page) {
  await Promise.allSettled([page.instance.pendingSearch])
  await simulate.sleep(0)
}

test('official WXML renders the home page and handles search, favorites, guide, and navigation', async () => {
  const { page, sandbox } = renderLibrary({ legacy: true })
  try {
    assert.match(page.dom.textContent, /乐谱库/)
    assert.match(page.dom.textContent, /正在载入曲库/)
    assert.ok(page.dom.querySelector('.search'))
    page.instance.onLoad()
    page.instance.onReady()
    await settle(page)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)
    assert.match(page.dom.textContent, /练习组 A/)
    dispatch(page, '.guide wx-button')
    await settle(page)
    assert.equal(page.dom.querySelector('.guide'), null)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)

    dispatch(page, '.view-toggle')
    await settle(page)
    assert.ok(page.dom.querySelector('.letter-index'))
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

    dispatch(page, 'app-navigation .trigger')
    await settle(page)
    assert.match(page.dom.textContent, /音阶/)
    dispatch(page, 'app-navigation .dropdown wx-button')
    await settle(page)
    assert.equal(sandbox.destinations.at(-1), '/pages/scales/index')
  } finally { page.detach() }
})

for (const [name, faults] of [['module', { module: 1 }], ['catalog', { catalog: 1 }]]) {
  test(`a ${name} failure renders an error and recovers through the actual retry control`, async () => {
    const { page } = renderLibrary({ faults })
    try {
      page.instance.onLoad()
      await settle(page)
      assert.match(page.dom.textContent, /乐谱库/)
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
    assert.match(page.dom.textContent, /乐谱库/)
    assert.equal(page.dom.querySelectorAll('.score-row').length, 12)
    dispatch(page, '.favorite')
    await settle(page)
    assert.match(page.dom.textContent, /收藏暂存/)
  } finally { page.detach() }
})
