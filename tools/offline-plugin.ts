import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/** Inspect the new output only, before publication merges retained old assets. */
export function offlinePlugin(): Plugin {
  let directory: string, base: string
  return {
    name: 'm3n-offline',
    apply: 'build',
    configResolved(config) { directory = resolve(config.root, config.build.outDir); base = config.base },
    writeBundle: {
      order: 'post',
      async handler() {
        const entries = []
        for (const file of (await readdir(directory, { recursive: true, withFileTypes: true }))
          .filter(entry => entry.isFile()).map(entry => resolve(entry.parentPath, entry.name).slice(directory.length + 1).replaceAll('\\', '/')).sort()) {
          if (file.startsWith('_') || file === 'sw.js' || file.endsWith('.map')) continue
          const bytes = await readFile(resolve(directory, file))
          entries.push({ url: base + file, integrity: `sha256-${createHash('sha256').update(bytes).digest('base64')}` })
        }
        const template = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8')
        const version = createHash('sha256').update(base).update(template).update(JSON.stringify(entries)).digest('hex').slice(0, 20)
        const config = { base, version, entries }
        await writeFile(resolve(directory, 'sw.js'), template.replace("'__M3N_OFFLINE_CONFIG__'", JSON.stringify(JSON.stringify(config))))
      },
    },
  }
}
