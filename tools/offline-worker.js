/* Generated with an exact snapshot of the site's current build. */
const { base, version, entries } = JSON.parse('__M3N_OFFLINE_CONFIG__')
const prefix = `m3n-offline:${base}:`
const cacheName = `${prefix}static:${version}`
const sharedCacheName = `${prefix}shared-v1`
const absolute = path => new URL(path, self.location.origin).href
const shell = absolute(`${base}index.html`)
const assets = new Set(entries.map(entry => absolute(entry.url)))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    try {
      // Bounded downloads avoid a burst of fonts, audio and module responses.
      for (const entry of entries) {
        const request = new Request(absolute(entry.url), { cache: 'reload', integrity: entry.integrity })
        const response = await fetch(request)
        if (!response.ok || (entry.url !== `${base}index.html` && response.headers.get('content-type')?.includes('text/html'))) throw new Error(`Offline download failed: ${entry.url}`)
        // Hosts may redirect index.html to the canonical homepage. A followed
        // response cannot be replayed for a navigation whose redirect mode is manual.
        await cache.put(request, response.redirected ? new Response(response.body, {
          status: response.status, statusText: response.statusText, headers: response.headers,
        }) : response)
      }
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
    // Updates wait for existing tabs to close, preserving unsaved editor work.
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(`${prefix}static:`) && name !== cacheName) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

async function sharedScore(request) {
  const cache = await caches.open(sharedCacheName).catch(() => null)
  if (!cache) return fetch(request)
  let response
  try {
    response = await fetch(request)
  } catch (error) {
    const cached = await cache.match(request)
    if (cached && Number(cached.headers.get('x-m3n-offline-expires')) > Date.now()) return cached
    await cache.delete(request)
    throw error
  }
  try {
    if (response.ok) {
      const payload = await response.clone().json().catch(() => null)
      const id = new URL(request.url).pathname.split('/').at(-1)
      const ttl = /^[a-f0-9]{12}$/.test(id) ? 7 : 15
      const expires = Date.parse(payload?.createdAt) + ttl * 86400000
      if (typeof payload?.source === 'string' && expires > Date.now()) {
        const headers = new Headers(response.headers)
        headers.set('x-m3n-offline-expires', String(expires))
        await cache.put(request, new Response(await response.clone().arrayBuffer(), { headers }))
      }
    } else if (response.status === 404 || response.status === 410) await cache.delete(request)
  } catch { /* Cache failures must not hide a successful network response. */ }
  return response
}

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(base)) return
  if (url.pathname.startsWith(`${base}api/`)) {
    const id = url.pathname.slice(`${base}api/scores/`.length)
    if (url.pathname.startsWith(`${base}api/scores/`) && /^([a-f0-9]{12}|[a-z0-9]+(?:_[a-z0-9]+)*_[0-9]{13})$/.test(id)) event.respondWith(sharedScore(request))
    return
  }
  // These public, integrity-checked files have one exact representation.
  // Hosts may add Vary: Origin, while module requests and precache GETs differ.
  // A shell and its catalogs always come from the same completed snapshot.
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(shell, { ignoreVary: true })).then(response => response || fetch(request)))
  } else if (assets.has(url.href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(request, { ignoreVary: true })).then(response => response || fetch(request)))
  }
})
