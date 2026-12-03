import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const { path, surface, ink } = JSON.parse(await readFile(resolve(root, 'src/lib/brand-icon.json'), 'utf8'))

function svg(rounded) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" role="img" aria-labelledby="title desc">
  <title id="title">Max口琴谱</title>
  <desc id="desc">朝右敞开的口琴，中间有两个吹孔和播放三角。</desc>
  <rect width="96" height="96"${rounded ? ' rx="22"' : ''} fill="${surface}"/>
  <path d="${path}" fill="${ink}" fill-rule="evenodd"/>
</svg>
`
}

function png(size, rounded = false) {
  return execFileSync('rsvg-convert', ['--width', String(size), '--height', String(size)], { input: svg(rounded) })
}

const assets = [
  ['public/favicon.svg', svg(true)],
  ['src/assets/brand/favicon.svg', svg(true)],
  ['src/assets/brand/favicon.png', png(32, true)],
  ['src/assets/brand/apple-touch-icon.png', png(180)],
  ['miniprogram/pages/library/brand-icon.png', png(144)],
]

for (const [file, contents] of assets) {
  const output = resolve(root, file)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, contents)
  console.log(`Generated ${file}`)
}
