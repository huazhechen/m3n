export type AssetFetcher = {
  fetch(request: Request): Promise<Response>
}

export type Env = {
  ASSETS: AssetFetcher
}

export function createWorker(env: Env) {
  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url)
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
      }

      const asset = await env.ASSETS.fetch(request)
      // A removed hashed module must not become a cacheable SPA document.
      if ((url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || url.pathname === '/score-catalog.json' || url.pathname === '/works-catalog.json' || url.pathname === '/asset-history.json' || url.pathname === '/sw.js') &&
        (asset.status === 404 || asset.headers.get('content-type')?.includes('text/html'))) {
        return new Response(request.method === 'HEAD' ? null : 'Asset not found. Refresh the page to load the current version.', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        })
      }
      if (url.pathname.startsWith('/fonts/')) {
        const response = new Response(asset.body, asset)
        response.headers.set('access-control-allow-origin', '*')
        response.headers.set('cache-control', 'public, max-age=0, must-revalidate')
        if (url.pathname.endsWith('.ttf')) response.headers.set('content-type', 'font/ttf')
        return response
      }
      return asset
    },
  }
}

export default {
  fetch(request: Request, env: Env) {
    return createWorker(env).fetch(request)
  },
}
