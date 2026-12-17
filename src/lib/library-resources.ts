export type BundleAsset = { url: string; bytes: number }
export type LibraryBundles = { sources: BundleAsset }
export type LibraryResourceProgress = { completed: number; total: number }
export type LibraryResourceOptions = { signal?: AbortSignal; onProgress?: (progress: LibraryResourceProgress) => void }

export async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    const { gunzipSync } = await import('fflate')
    return gunzipSync(data)
  }
  const stream = new Blob([Uint8Array.from(data)]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Readers share one download; cancellation removes only the waiting caller. */
export function createLibraryResources(bundles: LibraryBundles) {
  let sources: Record<string, string> | undefined
  let sourceRequest: Promise<void> | undefined
  let sourceBytes = 0
  const listeners = new Set<(progress: LibraryResourceProgress) => void>()
  const snapshot = () => ({ completed: sourceBytes, total: bundles.sources.bytes })
  const notify = () => { for (const listener of listeners) listener(snapshot()) }
  async function download(asset: BundleAsset, report: (bytes: number) => void) {
    const response = await fetch(asset.url)
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error('乐谱下载失败，请重试。')
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let loaded = 0
    if (reader) {
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          chunks.push(value); loaded += value.length
          report(Math.min(loaded, asset.bytes)); notify()
        }
      } finally { reader.releaseLock() }
    } else {
      const data = new Uint8Array(await response.arrayBuffer())
      chunks.push(data); loaded = data.length
    }
    if (loaded !== asset.bytes) throw new Error('资源包长度不一致，请刷新页面重试。')
    const bytes = new Uint8Array(loaded)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    report(loaded); notify()
    return inflate(bytes)
  }
  function start() {
    sourceRequest ??= (async () => {
      const data = await download(bundles.sources, bytes => { sourceBytes = bytes })
      const value: unknown = JSON.parse(new TextDecoder().decode(data))
      if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.values(value).every(source => typeof source === 'string')) {
        throw new Error('乐谱包格式无效，请刷新页面重试。')
      }
      sources = value as Record<string, string>
    })().catch(error => { sourceRequest = undefined; sourceBytes = 0; notify(); throw error })
    return sourceRequest
  }
  async function prepare({ signal, onProgress }: LibraryResourceOptions = {}) {
    signal?.throwIfAborted()
    if (onProgress) { listeners.add(onProgress); onProgress(snapshot()) }
    let abort: (() => void) | undefined
    try {
      await Promise.race([start(), new Promise<never>((_, reject) => {
        abort = () => reject(signal!.reason)
        signal?.addEventListener('abort', abort, { once: true })
      })])
      signal?.throwIfAborted()
    } finally {
      if (onProgress) listeners.delete(onProgress)
      if (abort) signal?.removeEventListener('abort', abort)
    }
  }
  return {
    prepare,
    async source(path: string): Promise<string> {
      await prepare()
      if (!sources || !Object.hasOwn(sources, path)) throw new Error('乐谱包缺少曲目，请刷新页面重试。')
      return sources[path]
    },
  }
}
