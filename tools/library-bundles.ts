import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { displayFontSources } from '../packages/numbered-notation/src/display-font-data.ts'

const root = resolve(import.meta.dirname, '..')
const hash = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')

/** Validate committed font outputs without requiring Python during web builds. */
export async function libraryFontBundle() {
  const directory = resolve(root, 'packages/numbered-notation/src/font-assets')
  const manifest = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8')) as {
    inputs: Record<string, string>
    fonts: Array<{ file: string; characters: string; weight: number; style: string; scope?: string; bytes: number; sha256: string }>
  }
  const scopes = ['library', 'works', 'examples']
  const expected = ['BarlowSemiCondensed-Medium.ttf', 'Bravura.ttf', ...scopes.map(scope => `NotoSansSC-${scope}.ttf`)].sort()
  const actual = manifest.fonts.map(font => font.file).sort()
  const chineseAssets = (await readdir(directory)).filter(file => file.startsWith('NotoSansSC-')).sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)
    || JSON.stringify(chineseAssets) !== JSON.stringify(scopes.map(scope => `NotoSansSC-${scope}.ttf`).sort())
    || scopes.some(scope => !manifest.fonts.some(font => font.scope === scope && font.file === `NotoSansSC-${scope}.ttf`))) {
    throw new Error('共享字体必须只包含三类中文 TTF 及公共西文、音乐字体，请运行 npm run prepare:scores。')
  }
  const sources = []
  for (const directory of ['scores', 'works', 'examples']) {
    for (const file of await readdir(resolve(root, 'src', directory), { recursive: true })) {
      if (file.endsWith('.m3n')) sources.push(`src/${directory}/${file.replaceAll('\\', '/')}`)
    }
  }
  if (sources.some(file => !manifest.inputs[file]) || Object.keys(manifest.inputs).filter(file => file.endsWith('.m3n')).length !== sources.length) {
    throw new Error('全库字体输入已变化，请运行 npm run prepare:scores。')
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
  const payload: Buffer[] = [], entries = []
  let offset = 0
  for (const font of manifest.fonts) {
    const data = await readFile(resolve(directory, font.file))
    if (data.length !== font.bytes || hash(data) !== font.sha256) throw new Error(`全库字体校验失败：${font.file}`)
    if (font.scope && font.scope !== 'library') continue
    entries.push({ ...font, offset, length: data.length })
    payload.push(data); offset += data.length
  }
  const index = Buffer.from(JSON.stringify(entries))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(index.length)
  return gzipSync(Buffer.concat([length, index, ...payload]), { level: 9 })
}

export function compressedSources(sources: Record<string, string>) {
  return gzipSync(Buffer.from(JSON.stringify(sources)), { level: 9 })
}
