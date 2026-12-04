import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compressedSources } from './library-bundles.ts'
import { createScoreCatalog } from './score-catalog-plugin.ts'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'miniprogram/cloud-assets/library')
mkdirSync(output, { recursive: true })
const { scores, sources } = await createScoreCatalog(root)
const write = (name: string, data: Buffer) => {
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 24)
  const file = `library/${name}-${hash}`
  writeFileSync(resolve(root, 'miniprogram/cloud-assets', file), data)
  return file
}
const sourceData = compressedSources(Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b))))
const sourceFile = write('scores', sourceData)
const catalogFile = write('catalog', Buffer.from(JSON.stringify({ scores, sourceFile })))
writeFileSync(resolve(root, 'miniprogram/cloud-assets/library-manifest.json'), JSON.stringify({ catalogFile }, null, 2) + '\n')
