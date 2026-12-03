import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { build } from 'vite'
import { offlinePlugin } from './offline-plugin.ts'

const origin = 'https://example.test'
const template = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8')
const response = (body, type = 'text/javascript') => new Response(body, { headers: { 'content-type': type } })
function storage() {
  const stores = new Map()
  const key = request => typeof request === 'string' ? request : request.url
  return {
    stores,
    async keys() { return [...stores.keys()] },
    async delete(name) { return stores.delete(name) },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map())
      const items = stores.get(name)
      return {
        async put(request, value) { items.set(key(request), value.clone()) },
        async match(request) { return items.get(key(request))?.clone() },
        async delete(request) { return items.delete(key(request)) },
      }
    },
  }
}
function worker({ base = '/score/', version = 'one', caches = storage(), fetch = async () => response('asset') } = {}) {
  const events = {}
  const config = { base, version, entries: ['index.html', 'score-catalog.json', 'assets/deferred.js'].map(file => ({ url: base + file })) }
  vm.runInNewContext(template.replace("'__M3N_OFFLINE_CONFIG__'", JSON.stringify(JSON.stringify(config))), {
    self: { location: { origin }, clients: { claim: async () => {} }, addEventListener: (name, handler) => { events[name] = handler } },
    caches, fetch, Request, Response, Headers, URL, Date,
  })
  return {
    caches,
    lifecycle(name) { let pending; events[name]({ waitUntil: promise => { pending = promise } }); return pending },
    request(path, options = {}) {
      let pending
      events.fetch({ request: { url: new URL(path, origin).href, method: 'GET', mode: 'cors', ...options }, respondWith: promise => { pending = promise } })
      return pending
    },
  }
}

test('offline navigation, unvisited modules and catalogs use one snapshot; API writes and other scopes bypass caching', async () => {
  const instance = worker()
  await instance.lifecycle('install')
  await instance.lifecycle('activate')
  for (const path of ['/score/editor/local-test', '/score/tools/scales', '/score/?doc=manual']) {
    assert.equal(await (await instance.request(path, { mode: 'navigate' })).text(), 'asset')
  }
  assert.equal(await (await instance.request('/score/assets/deferred.js')).text(), 'asset')
  assert.equal(await (await instance.request('/score/score-catalog.json')).text(), 'asset')
  assert.equal(instance.request('/score/api/scores', { method: 'POST' }), undefined)
  assert.equal(instance.request('/other/editor', { mode: 'navigate' }), undefined)
  assert.equal(instance.request('https://elsewhere.test/score/index.html'), undefined)
  assert.equal(instance.request('/score/assets/missing.js'), undefined)
})

test('public snapshot reads ignore host Vary headers on module and shell requests', async () => {
  const caches = storage(), open = caches.open.bind(caches)
  caches.open = async name => {
    const cache = await open(name), match = cache.match.bind(cache)
    // Model a host adding Vary: Origin to responses fetched without an Origin
    // during installation. CORS module requests carry a different Origin header.
    cache.match = (request, options) => options?.ignoreVary ? match(request) : Promise.resolve(undefined)
    return cache
  }
  let connected = true
  const instance = worker({ caches, fetch: async () => {
    if (!connected) throw new Error('offline')
    return new Response('snapshot', { headers: { 'content-type': 'text/javascript', vary: 'Origin' } })
  } })
  await instance.lifecycle('install')
  connected = false
  assert.equal(await (await instance.request('/score/assets/deferred.js', { headers: new Headers({ origin }) })).text(), 'snapshot')
  assert.equal(await (await instance.request('/score/tools/scales', { mode: 'navigate' })).text(), 'snapshot')
})

test('a canonical redirect during precache does not taint offline navigation', async t => {
  const html = '<html>Offline shell</html>'
  const server = createServer((request, response) => {
    if (request.url === '/index.html') response.writeHead(307, { location: '/' }).end()
    else response.writeHead(200, { 'content-type': 'text/html' }).end(html)
  })
  server.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const shell = await fetch(`http://127.0.0.1:${server.address().port}/index.html`)
  assert.equal(shell.redirected, true)
  const instance = worker({ base: '/', fetch: async request => request.url.endsWith('/index.html') ? shell : response('asset') })
  await instance.lifecycle('install')
  const navigation = await instance.request('/editor', { mode: 'navigate', redirect: 'manual' })
  assert.equal(navigation.redirected, false)
  assert.equal(navigation.status, 200)
  assert.equal(navigation.headers.get('content-type'), 'text/html')
  assert.equal(await navigation.text(), html)
})

test('a failed or HTML-fallback download removes only the incomplete version; activation retires only its own scope', async () => {
  const caches = storage()
  const previous = worker({ caches })
  await previous.lifecycle('install')
  const other = worker({ caches, base: '/other/' })
  await other.lifecycle('install')
  const failed = worker({ caches, version: 'broken', fetch: async () => response('<html>Fallback</html>', 'text/html') })
  await assert.rejects(failed.lifecycle('install'), /Offline download failed/)
  assert.deepEqual(await caches.keys(), ['m3n-offline:/score/:static:one', 'm3n-offline:/other/:static:one'])
  const next = worker({ caches, version: 'two' })
  await next.lifecycle('install')
  assert.ok((await caches.keys()).includes('m3n-offline:/score/:static:one'))
  await next.lifecycle('activate')
  assert.deepEqual(await caches.keys(), ['m3n-offline:/other/:static:one', 'm3n-offline:/score/:static:two'])
})

test('visited shared scores survive disconnection, but expired or deleted shares do not', async () => {
  let online = true, missing = false
  const instance = worker({ fetch: async () => {
    if (!online) throw new Error('offline')
    if (missing) return new Response(null, { status: 404 })
    return Response.json({ source: 'N: 1 2 3 4 |||', createdAt: new Date().toISOString() })
  } })
  const path = '/score/api/scores/abcdef123456'
  assert.ok((await instance.request(path)).ok)
  online = false
  assert.equal((await (await instance.request(path)).json()).source, 'N: 1 2 3 4 |||')
  const cache = await instance.caches.open('m3n-offline:/score/:shared-v1')
  await cache.put(origin + path, new Response('{}', { headers: { 'x-m3n-offline-expires': '1' } }))
  await assert.rejects(instance.request(path), /offline/)
  online = true
  await instance.request(path)
  missing = true
  assert.equal((await instance.request(path)).status, 404)
  online = false
  await assert.rejects(instance.request(path), /offline/)
})

test('production offline snapshots include public files and all deferred assets with integrity at either base', async () => {
  const root = await mkdtemp(join(tmpdir(), 'm3n-offline-build-'))
  try {
    await mkdir(join(root, 'public'))
    await writeFile(join(root, 'public/score-catalog.json'), '{"scores":[]}')
    await writeFile(join(root, 'public/_headers'), 'private hosting rules')
    await writeFile(join(root, 'index.html'), '<script type="module" src="/main.js"></script>')
    await writeFile(join(root, 'main.js'), 'export const deferred = () => import("./deferred.js"); console.log(deferred)')
    await writeFile(join(root, 'deferred.js'), 'export default "offline editor"')
    for (const base of ['/', '/score/']) {
      await build({ root, base, configFile: false, logLevel: 'silent', plugins: [offlinePlugin()] })
      const script = await readFile(join(root, 'dist/sw.js'), 'utf8')
      const config = JSON.parse(JSON.parse(script.match(/JSON.parse\((".*")\)/)[1]))
      assert.equal(config.base, base)
      assert.ok(config.entries.some(entry => entry.url === base + 'score-catalog.json'))
      assert.ok(config.entries.some(entry => entry.url.includes('/assets/deferred-')))
      assert.ok(!config.entries.some(entry => entry.url.includes('_headers')))
      for (const entry of config.entries) {
        const data = await readFile(join(root, 'dist', entry.url.slice(base.length)))
        assert.equal(entry.integrity, `sha256-${createHash('sha256').update(data).digest('base64')}`)
      }
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})
