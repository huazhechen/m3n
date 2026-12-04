import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { gzipSync } from 'node:zlib'

export const testRoot = resolve(process.env.M3N_MINIPROGRAM_TEST_ROOT || 'miniprogram/dist')

export function createSandbox(root = testRoot, { scores, legacy = false, globals = {}, faults = {}, route = 'library' } = {}) {
  scores ??= ['a', 'b', 'c'].flatMap((initial, group) => Array.from({ length: 4 }, (_, index) => ({
    slug: `${initial}${index}`, title: `练习 ${initial.toUpperCase()} ${index + 1}`,
    titleSortKey: `${initial}${index}`, searchText: `练习 group-${initial} ${index + 1}`,
    category: { id: initial, title: `练习组 ${initial.toUpperCase()}`, order: group, itemOrder: index },
  })))
  if (route === 'reader') scores = [{ slug: 'exercise', sourcePath: 'exercise.m3n', title: '画布练习', titleSortKey: 'huabu', searchText: '画布练习' }]
  const storage = new Map()
  const definitions = {}
  const modules = new Map()
  const loaded = []
  const destinations = []
  const scrolls = []
  const context = createContext({
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    wx: {
      getStorageSync(key) { if (faults.storage) throw new Error('Storage unavailable'); return storage.get(key) },
      setStorageSync(key, value) { if (faults.storage) throw new Error('Storage unavailable'); storage.set(key, value) },
      removeStorageSync: key => storage.delete(key),
      getFileSystemManager: () => ({ readFileSync(file) {
        if (route === 'reader' && file === 'library/scores.gz.br') {
          if (faults.score) { faults.score--; throw new Error('Score unavailable') }
          return Uint8Array.from(gzipSync(JSON.stringify({ 'exercise.m3n': '{title="画布练习"}{4/4}\nN: 1 2 3 4 | 5 4 3 2 |||\nL: 甲 乙 丙 丁 | 戊 己 庚 辛' }))).buffer
        }
        assert.equal(file, 'library/catalog.json', 'the home page must not load scores, fonts or audio')
        if (faults.catalog) { faults.catalog--; throw new Error('Catalog unavailable') }
        return Uint8Array.from(Buffer.from(JSON.stringify({ scores }))).buffer
      } }),
      getWindowInfo() { if (faults.geometry) throw new Error('Device info unavailable'); return { statusBarHeight: 24, windowWidth: 390 } },
      getSystemInfoSync: () => ({ statusBarHeight: 24, windowWidth: 390 }),
      getMenuButtonBoundingClientRect: () => ({ top: 30, bottom: 62, left: 290 }),
      loadFontFace({ success, fail }) { if (faults.font) { faults.font--; fail() } else success() },
      navigateTo: ({ url }) => destinations.push(url),
      navigateBack() {}, reLaunch() {}, pageScrollTo: options => scrolls.push(options),
    },
    getCurrentPages: () => [{ route: 'pages/library/index' }],
    Page: value => { definitions.page = value },
    Component: value => { definitions.navigation = value },
    App: value => { definitions.app = value },
    ...globals,
  })
  if (legacy) runInContext(`
    Intl = undefined; TextDecoder = undefined; TextEncoder = undefined;
    WebAssembly = undefined; BigInt = undefined;
    Object.fromEntries = undefined;
    Uint32Array.from = undefined;
    Array.prototype.at = undefined;
    Array.prototype.findLast = undefined;
    Array.prototype.findLastIndex = undefined;
    String.prototype.at = undefined;
    String.prototype.matchAll = undefined;
    const NativeRegExp = RegExp;
    RegExp = function(pattern, flags) {
      if (/\\\\[pP]\\{/.test(String(pattern))) throw new SyntaxError('Unicode properties unavailable');
      return new NativeRegExp(pattern, flags);
    };
    RegExp.prototype = NativeRegExp.prototype;
  `, context)
  function load(file) {
    const path = resolve(root, file)
    if (faults.readerModule && /\/(?:score|rendering|library|reader-settings)\.js$/.test(path)) {
      faults.readerModule--
      throw new SyntaxError('Reader module unavailable')
    }
    if (faults.module && path.endsWith('/shared/library.js')) {
      faults.module--
      throw new SyntaxError('Module unavailable')
    }
    if (modules.has(path)) return modules.get(path).exports
    const module = { exports: {} }
    modules.set(path, module)
    loaded.push(path)
    try {
      const evaluate = runInContext(`(function(require, module, exports) {\n${readFileSync(path, 'utf8')}\n})`, context, { filename: path })
      evaluate(specifier => load(resolve(dirname(path), specifier + '.js')), module, module.exports)
    } catch (error) { modules.delete(path); throw error }
    return module.exports
  }
  load('app.js')
  load('components/navigation/index.js')
  load('pages/' + route + '/index.js')
  assert.ok(definitions.page, 'the home page registers before any feature module loads')
  function page() {
    return { ...definitions.page, renderer: 'webview', data: structuredClone(definitions.page.data), setData(value) { Object.assign(this.data, value) } }
  }
  return { context, definitions, page, storage, loaded, destinations, scrolls, faults, scores, load }
}
