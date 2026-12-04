import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { createSandbox, testRoot } from './test-sandbox.mjs'

const sourceRoot = fileURLToPath(new URL('.', import.meta.url))

async function openLibrary(projectDirectory, globals = {}) {
  const config = JSON.parse(readFileSync(resolve(projectDirectory, 'project.config.json'), 'utf8'))
  const root = resolve(projectDirectory, config.miniprogramRoot)
  const app = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8'))
  const scores = [{ slug: 'exercise', title: '练习', titleSortKey: 'lianxi', searchText: '练习', category: { id: 'practice', title: '练习曲', order: 0, itemOrder: 0 } }]
  let definition
  const storage = new Map([['m3n:library-view', 'alphabetical']])
  const context = createContext({
    console: { ...console, log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    wx: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      getFileSystemManager: () => ({ readFileSync(path) {
        assert.equal(path, 'library/catalog.json')
        return Uint8Array.from(Buffer.from(JSON.stringify({ scores }))).buffer
      } }),
    },
    Page: value => { definition = value },
    App() {},
    ...globals,
  })
  const modules = new Map()
  function load(path) {
    if (modules.has(path)) return modules.get(path).exports
    const module = { exports: {} }
    modules.set(path, module)
    const evaluate = runInContext(`(function(require, module, exports) {\n${readFileSync(path, 'utf8')}\n})`, context, { filename: path })
    evaluate(specifier => load(resolve(dirname(path), specifier + '.js')), module, module.exports)
    return module.exports
  }
  load(resolve(root, 'app.js'))
  load(resolve(root, app.pages[0] + '.js'))
  assert.ok(definition, 'the home page registers before loading the catalog')
  const page = { ...definition, data: structuredClone(definition.data), setData(value) { Object.assign(this.data, value) } }
  page.onLoad()
  await page.pendingSearch
  assert.equal(page.data.loading, false)
  assert.equal(page.data.error, '')
  assert.equal(page.data.groups[0].items[0].slug, 'exercise')
  return page
}

for (const directory of ['.', 'dist']) {
  test(`the project imported from ${directory} opens the built library`, async () => {
    await openLibrary(resolve(sourceRoot, directory))
  })
}

for (const [name, Intl] of [['missing', undefined], ['without Collator', {}]]) {
  test(`the home page loads when Intl is ${name}`, async () => {
    await openLibrary(resolve(sourceRoot, 'dist'), { Intl })
  })
}

test('dismissing the introduction preserves the loaded catalog and view preferences', async () => {
  const page = await openLibrary(resolve(sourceRoot, 'dist'))
  assert.equal(page.data.showGuide, true)
  assert.equal(page.data.alphabetical, true)
  const groups = page.data.groups
  page.setData({ headerHeight: 123, showIndex: true, favoriteError: '收藏暂存于本次页面' })
  page.dismissGuide()
  assert.equal(page.data.showGuide, false)
  assert.equal(page.data.groups, groups)
  assert.equal(page.data.alphabetical, true)
  assert.equal(page.data.showIndex, true)
  assert.equal(page.data.headerHeight, 123)
  assert.equal(page.data.favoriteError, '收藏暂存于本次页面')
})

test('the home page boots without parser, audio, or modern optional APIs', async () => {
  const sandbox = createSandbox(testRoot, { legacy: true })
  const page = sandbox.page()
  page.onLoad()
  await page.pendingSearch
  assert.equal(page.data.error, '')
  assert.equal(page.data.scores.length, 12)
  assert.equal(page.data.groups.length, 3)
  assert.deepEqual(sandbox.loaded.map(path => path.slice(testRoot.length + 1)), [
    'app.js', 'components/navigation/index.js', 'shared/build-info.js', 'pages/library/index.js', 'shared/library.js',
  ])
})

test('a feature module startup failure leaves a registered page with an error and working retry', async () => {
  const sandbox = createSandbox(testRoot, { faults: { module: 1 } })
  const page = sandbox.page()
  page.onLoad()
  assert.equal(page.data.loading, false)
  assert.match(page.data.error, /Module unavailable/)
  page.retry()
  await page.pendingSearch
  assert.equal(page.data.error, '')
  assert.equal(page.data.scores.length, 12)
})

test('native build identity records the source revision and dirty state', () => {
  const sandbox = createSandbox(testRoot)
  const build = sandbox.load('shared/build-info.js')
  assert.match(build.revision, /^[a-f0-9]{40}$/)
  assert.equal(build.hash, build.revision.slice(0, 8) + (build.dirty ? '+' : ''))
  assert.equal(sandbox.definitions.navigation.data.buildHash, build.hash)
})

test('app preloads HTTPS fonts while keeping the home page available after a font failure', async () => {
  const sandbox = createSandbox()
  const requests = []
  sandbox.context.wx.loadFontFace = options => { requests.push(options); options.fail({ errMsg: 'network unavailable' }) }
  sandbox.definitions.app.onLaunch()
  const page = sandbox.page()
  page.onLoad()
  await page.pendingSearch
  assert.equal(requests.length, 2)
  assert.ok(requests.every(request => request.source.startsWith('url("https://score.cheesefans.com/fonts/')))
  assert.equal(page.data.error, '')
  assert.equal(page.data.scores.length, 12)
})
