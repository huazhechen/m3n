import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'
import { chromiumLaunchOptions } from './lib/chromium-options.mjs'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
for (const scope of ['/', '/score/']) {
  for (const storageFailure of [false, true]) {
    test(`cleanup handles scope ${scope}, storage denied ${storageFailure}`, async () => {
      const handlers = {}, deleted = []
      let skipped = 0, claimed = 0, unregistered = 0
      runInNewContext(source, {
        URL,
        self: {
          addEventListener: (name, callback) => { handlers[name] = callback },
          skipWaiting: async () => { skipped++ },
          clients: { claim: async () => { claimed++ } },
          registration: { scope: `https://example.test${scope}`, unregister: async () => { unregistered++ } },
        },
        caches: {
          keys: async () => {
            if (storageFailure) throw new Error('Storage denied')
            return ['m3n-offline:/:static:v1', 'm3n-offline:/score/:static:v2', 'm3n-offline:/score/:shared-v1', 'm3n-instrument-tones']
          },
          delete: async key => { deleted.push(key); throw new Error('Deletion failed') },
        },
      })
      let pending
      const event = { waitUntil: value => { pending = value } }
      handlers.install(event)
      await pending
      handlers.activate(event)
      await pending
      assert.equal(skipped, 1)
      assert.equal(claimed, 1)
      assert.equal(unregistered, 1)
      assert.deepEqual(Object.keys(handlers).sort(), ['activate', 'install'])
      assert.deepEqual(deleted, storageFailure ? [] : scope === '/' ? ['m3n-offline:/:static:v1'] : ['m3n-offline:/score/:static:v2', 'm3n-offline:/score/:shared-v1'])
    })
  }
}

test('installed cache-first workers recover existing tabs at root and subpaths', async () => {
  let cleanup = false
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    if (request.url.endsWith('/sw.js')) {
      const scope = request.url.slice(0, -'sw.js'.length)
      response.setHeader('Content-Type', 'application/javascript')
      response.end(cleanup ? source : `
        self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
        self.addEventListener('activate', event => event.waitUntil((async () => {
          await (await caches.open('m3n-offline:${scope}:static:legacy')).put('${scope}', new Response('<title>cached</title><input id="draft">', {headers: {'Content-Type': 'text/html'}}));
          await self.clients.claim();
        })()));
        self.addEventListener('fetch', event => event.respondWith(caches.match('${scope}').then(value => value || fetch(event.request))));
      `)
    } else {
      response.setHeader('Content-Type', 'text/html')
      response.end('<title>network</title><input id="draft">')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const browser = await chromium.launch(chromiumLaunchOptions())
  try {
    for (const scope of ['/', '/score/']) {
      cleanup = false
      const context = await browser.newContext()
      try {
        const page = await context.newPage()
        const origin = `http://127.0.0.1:${server.address().port}`
        await page.goto(origin + scope)
        await page.evaluate(async scope => {
          await navigator.serviceWorker.register(scope + 'sw.js', { scope, updateViaCache: 'none' })
          await navigator.serviceWorker.ready
        }, scope)
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
        await page.reload()
        assert.equal(await page.title(), 'cached')
        await page.locator('#draft').fill('unsaved work')
        const otherScope = scope === '/' ? '/score/' : '/'
        await page.evaluate(async otherScope => {
          localStorage.setItem('m3n:local-scores', 'saved work')
          await caches.open(`m3n-offline:${otherScope}:static:keep`)
          await caches.open('m3n-instrument-tones')
        }, otherScope)
        cleanup = true
        await page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration()
          await registration.update()
        })
        await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
        await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())),
          { intervals: [20, 40, 80, 100] }).toBe(false)
        assert.equal(await page.locator('#draft').inputValue(), 'unsaved work')
        const result = await page.evaluate(async () => ({
          body: await (await fetch(location.href)).text(),
          caches: await caches.keys(),
          saved: localStorage.getItem('m3n:local-scores'),
        }))
        assert.match(result.body, /<title>network<\/title>/)
        assert.equal(result.saved, 'saved work')
        assert.deepEqual(result.caches.sort(), [`m3n-offline:${otherScope}:static:keep`, 'm3n-instrument-tones'].sort())
        await page.reload()
        assert.equal(await page.title(), 'network')
      } finally { await context.close() }
    }
  } finally {
    await browser.close()
    await new Promise(resolve => server.close(resolve))
  }
})
