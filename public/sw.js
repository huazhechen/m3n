// Keep this endpoint available for browsers with any older full-site worker.
// Cache ownership includes the deployment scope and covers every old version.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Release existing tabs from the old fetch handler without reloading editors.
    try { await self.clients.claim() } catch { /* Continue cleanup if a client closed. */ }
    try {
      const prefix = `m3n-offline:${new URL(self.registration.scope).pathname}:`
      const keys = await caches.keys()
      await Promise.allSettled(keys.filter(key => key.startsWith(prefix)).map(key => caches.delete(key)))
    } catch { /* Storage denial must still allow the worker to unregister. */ }
    await self.registration.unregister()
  })())
})
