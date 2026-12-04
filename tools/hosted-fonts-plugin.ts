import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Stable HTTPS endpoints for clients which cannot consume the bundled Data URLs. */
export function hostedFontsPlugin(): Plugin {
  const files = [
    ['Bravura.ttf', '../packages/numbered-notation/src/font-assets/Bravura.ttf'],
    ['BarlowSemiCondensed-Medium.ttf', '../packages/numbered-notation/src/font-assets/BarlowSemiCondensed-Medium.ttf'],
    ['OFL-Bravura.txt', '../public/licenses/bravura/LICENSE.txt'],
    ['OFL-Barlow.txt', '../public/licenses/barlow/LICENSE.txt'],
  ] as const
  return {
    name: 'm3n-hosted-fonts',
    apply: 'build',
    generateBundle() {
      for (const [name, path] of files) {
        this.emitFile({ type: 'asset', fileName: 'fonts/' + name, source: readFileSync(new URL(path, import.meta.url)) })
      }
    },
  }
}
