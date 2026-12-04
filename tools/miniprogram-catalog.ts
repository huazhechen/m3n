import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compressedSources } from './library-bundles.ts'
import { createScoreCatalog } from './score-catalog-plugin.ts'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'miniprogram/dist/library')
mkdirSync(output, { recursive: true })
const { scores, sources } = await createScoreCatalog(root)
const sourceData = compressedSources(Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b))))
// The .br suffix is allowed by WeChat's package whitelist; the contents remain gzip.
writeFileSync(resolve(output, 'scores.gz.br'), sourceData)
writeFileSync(resolve(output, 'catalog.json'), JSON.stringify({ scores }))
