import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { readerLayoutFingerprint } from './prepare-reader-layouts.mjs'

const moduleId = 'virtual:m3n-reader-layouts'
const resolvedId = `\0${moduleId}`
const file = new URL('../config/reader-layouts.json', import.meta.url)

export function readerLayoutPlugin({ online = false } = {}): Plugin {
  return {
    name: 'm3n-reader-layouts',
    resolveId(id) { if (id === moduleId) return resolvedId },
    async load(id) {
      if (id !== resolvedId) return
      if (online) return 'export default ""'
      this.addWatchFile(file.pathname)
      const json = await readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '{}'
        throw error
      })
      const data = JSON.parse(json)
      if (data.fingerprint !== readerLayoutFingerprint()) return 'export default ""'
      const entries = Object.values(data.files as Record<string, { key: string; widths: unknown }>).map(({ key, widths }) => [key, widths])
      const encoded = gzipSync(JSON.stringify(entries), { level: 9 }).toString('base64')
      return `export default ${JSON.stringify(encoded)}`
    },
  }
}
