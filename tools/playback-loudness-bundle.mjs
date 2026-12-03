import { build } from 'vite'
import { resolve } from 'node:path'

await build({ configFile: false, logLevel: 'error',
  build: { outDir: resolve(process.argv[2]), minify: false,
    lib: { entry: new URL('./playback-loudness-browser.mjs', import.meta.url).pathname,
      name: 'audioAudit', formats: ['iife'], fileName: () => 'bundle.js' } } })
