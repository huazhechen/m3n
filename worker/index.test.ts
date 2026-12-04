import { describe, expect, it } from 'vitest'
import { createWorker, type Env } from './index'

function testWorker(assetResponse?: () => Response) {
  const env: Env = {
    ASSETS: { async fetch() { return assetResponse?.() ?? new Response('asset') } },
  }
  return { worker: createWorker(env) }
}

describe('Cloudflare static assets', () => {
  it.each(['GET', 'HEAD'])('rejects SPA HTML returned for a missing module (%s)', async method => {
    const { worker } = testWorker(() => new Response('<html>SPA</html>', {
      headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' },
    }))
    const response = await worker.fetch(new Request('https://m3n.example/assets/old-build.js', { method }))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-type')).toContain('text/plain')
    if (method === 'HEAD') expect(await response.text()).toBe('')
  })

  it.each(['/score-catalog.json', '/works-catalog.json', '/asset-history.json', '/sw.js', '/fonts/missing.ttf'])('rejects SPA fallback for missing data (%s)', async path => {
    const { worker } = testWorker(() => new Response('<html>SPA</html>', { headers: { 'content-type': 'text/html' } }))
    const response = await worker.fetch(new Request(`https://m3n.example${path}`))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it.each(['GET', 'HEAD'])('serves revalidated font data with cross-origin access (%s)', async method => {
    const bytes = new Uint8Array([0, 1, 0, 0, 1, 2])
    const { worker } = testWorker(() => new Response(method === 'HEAD' ? null : bytes, {
      headers: { 'content-type': 'application/octet-stream', etag: 'font-version' },
    }))
    const response = await worker.fetch(new Request('https://m3n.example/fonts/Bravura.ttf', { method }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('font/ttf')
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('cache-control')).toContain('must-revalidate')
    expect(response.headers.get('etag')).toBe('font-version')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(method === 'HEAD' ? new Uint8Array() : bytes)
  })

  it('preserves valid JavaScript, immutable caching and deep-link HTML', async () => {
    const script = 'export default 1'
    const { worker } = testWorker(() => new Response(script, {
      headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' },
    }))
    const response = await worker.fetch(new Request('https://m3n.example/assets/current.js'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/javascript')
    expect(response.headers.get('cache-control')).toContain('immutable')
    expect(await response.text()).toBe(script)
    const page = testWorker(() => new Response('<html>SPA</html>', { headers: { 'content-type': 'text/html' } }))
    const deepLink = await page.worker.fetch(new Request('https://m3n.example/example'))
    expect(deepLink.status).toBe(200)
    expect(await deepLink.text()).toBe('<html>SPA</html>')
  })

  it.each(['GET', 'POST'])('returns 404 for retired score APIs (%s)', async method => {
    const { worker } = testWorker(() => { throw new Error('API requests must not reach SPA assets') })
    const response = await worker.fetch(new Request('https://m3n.example/api/scores/submissions', { method }))
    expect(response.status).toBe(404)
  })
})
