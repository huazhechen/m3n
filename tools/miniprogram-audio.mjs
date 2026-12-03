import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { crc32 } from 'node:zlib'

/** Publish exactly the same SF3 bytes used by the web player. */
export function buildMiniAudio(root) {
  const output = resolve(root, 'miniprogram/cloud-assets')
  rmSync(output, { recursive: true, force: true })
  mkdirSync(resolve(output, 'audio'), { recursive: true })
  const manifest = {}
  for (const tone of ['piano', 'harmonica', 'guitar', 'violin', 'flute']) {
    const data = readFileSync(resolve(root, `packages/score-renderer/vendor/soundfonts/FluidR3-${tone}-q8.sf3`))
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 24)
    const file = `audio/${tone}-${hash}.sf3`
    writeFileSync(resolve(output, file), data)
    manifest[tone] = { file, bytes: data.length, crc32: crc32(data) }
    console.log(`音源 ${tone} ${(data.length / 1024).toFixed(0)} KiB`)
  }
  cpSync(resolve(root, 'public/licenses/fluidr3'), resolve(output, 'licenses/fluidr3'), { recursive: true })
  writeFileSync(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}
