import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { crc32 } from 'node:zlib'

/** Place the same SF3 bytes used by the web player in two on-demand subpackages. */
export function buildMiniAudio(root, output) {
  const manifest = {}
  for (const group of [
    { directory: 'tone-piano', tones: ['piano'] },
    { directory: 'tone-instruments', tones: ['harmonica', 'guitar', 'violin', 'flute'] },
  ]) {
    mkdirSync(resolve(output, group.directory), { recursive: true })
    const files = {}
    for (const tone of group.tones) {
      const data = readFileSync(resolve(root, `packages/score-renderer/vendor/soundfonts/FluidR3-${tone}-q8.sf3`))
      // WeChat only packs approved extensions; bytes remain the original SF3.
      const file = `${group.directory}/${tone}.sf3.br`
      writeFileSync(resolve(output, file), data)
      files[tone] = file
      manifest[tone] = { file, bytes: data.length, crc32: crc32(data) }
      console.log(`音源 ${tone} ${(data.length / 1024).toFixed(0)} KiB`)
    }
    writeFileSync(resolve(output, group.directory, 'index.js'), `const files = ${JSON.stringify(files)}\nexports.read = tone => {\n  if (!files[tone]) throw new Error('未知音色。')\n  return wx.getFileSystemManager().readFileSync(files[tone])\n}\n`)
  }
  return manifest
}
