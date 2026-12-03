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

  it.each(['/score-catalog.json', '/works-catalog.json', '/asset-history.json', '/sw.js'])('rejects SPA fallback for missing data (%s)', async path => {
    const { worker } = testWorker(() => new Response('<html>SPA</html>', { headers: { 'content-type': 'text/html' } }))
    const response = await worker.fetch(new Request(`https://m3n.example${path}`))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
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
    const deepLink = await page.worker.fetch(new Request('https://m3n.example/scores/huan_le_song_01'))
    expect(deepLink.status).toBe(200)
    expect(await deepLink.text()).toBe('<html>SPA</html>')
  })

  it.each(['GET', 'POST'])('returns 404 for retired score APIs (%s)', async method => {
    const { worker } = testWorker(() => { throw new Error('API requests must not reach SPA assets') })
    const response = await worker.fetch(new Request('https://m3n.example/api/scores/submissions', { method }))
    expect(response.status).toBe(404)
  })
})
