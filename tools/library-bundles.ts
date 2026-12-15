import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { CJK_FONT } from '../packages/numbered-notation/src/font-resources.ts'
import { displayFontSources } from '../packages/numbered-notation/src/display-font-data.ts'

const root = resolve(import.meta.dirname, '..')
const hash = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')

/** Validate committed font outputs without requiring Python during web builds. */
export async function validateScoreFonts() {
  const directory = resolve(root, 'packages/numbered-notation/src/font-assets')
  const manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8')) as {
    cjk: typeof CJK_FONT
    inputs: Record<string, string>
    fonts: Array<{ file: string; characters: string; weight: number; style: string; bytes: number; sha256: string }>
  }
  if (JSON.stringify(manifest.cjk) !== JSON.stringify(CJK_FONT) || !manifest.inputs['tools/fonts/NotoSansCJKsc-Regular.otf']) {
    throw new Error('共享中文字体清单已过期，请运行 npm run prepare:scores。')
  }
  const expected = ['BarlowSemiCondensed-Medium.ttf', 'Bravura.ttf']
  if (JSON.stringify(manifest.fonts.map(font => font.file).sort()) !== JSON.stringify(expected)) {
    throw new Error('西文及音乐字体清单异常，请运行 npm run prepare:scores。')
  }
  for (const [file, digest] of Object.entries(manifest.inputs)) {
    if (hash(await readFile(resolve(root, file))) !== digest) throw new Error(`全库字体已过期：${file}。请运行 npm run prepare:scores。`)
  }
  for (const file of ['BarlowSemiCondensed-Medium.ttf', 'Bravura.ttf']) {
    const webFont = await readFile(resolve(directory, file.replace('.ttf', '.woff2')))
    if (displayFontSources[file] !== `data:font/woff2;base64,${webFont.toString('base64')}`) {
      throw new Error(`内嵌网页字体已过期：${file}。请运行 npm run prepare:scores。`)
    }
  }
  for (const font of [...manifest.fonts, manifest.cjk]) {
    const data = await readFile(resolve(directory, font.file))
    if (data.length !== font.bytes || hash(data) !== font.sha256) throw new Error(`全库字体校验失败：${font.file}`)
  }
}

export function compressedSources(sources: Record<string, string>) {
  return gzipSync(Buffer.from(JSON.stringify(sources)), { level: 9 })
}
