import type { Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { scoreMetadataFromSource } from '@m3n/notation'
import { compressedSources } from './library-bundles.ts'

// Functional document tests exercise the real MarkdownBook/editor/player with
// two short synthetic examples. The complete shipped manuals remain covered by
// m3n-docs.test.ts; their size must not multiply every browser interaction.
export function e2eDocumentFixtures(): Plugin {
  let base: string
  return {
    name: 'e2e-document-fixtures',
    enforce: 'pre',
    configResolved(config) { base = config.base },
    load(id) {
      const name = /\/docs\/(GUIDE|MANUAL)\.md\?raw$/.exec(id)?.[1]
      if (!name) return
      const title = name === 'GUIDE' ? 'M3N 入门指南' : 'M3N 手册'
      const markdown = `# ${title}\n\n[M3N 手册](MANUAL.md)\n\n## 播放示例\n\n`
        + '```m3n\n{title="示例甲"}{4/4}{240qpm}\nN: 1 2 3 4 |||\n```\n\n'
        + '## 第二个示例\n\n```m3n\n{title="示例乙"}{4/4}\nN: 4 3 2 1 |||\n```\n'
      return `export default ${JSON.stringify(markdown)}`
    },
    // Keep real HTTP loading and decompression, with a small synthetic catalog.
    // Unlike context-wide request interception, this preserves browser caching.
    // The editor's default route ID also resolves to a synthetic score.
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const catalogAsset = bundle['score-catalog.json']
        if (!catalogAsset || catalogAsset.type !== 'asset') throw new Error('Missing E2E catalog')
        const source = '{title="目录读取测试"}{4/4}\nN: 1 2 3 4 |||'
        const entries = [['catalog-probe', 'catalog-probe.m3n'], ['huan_le_song_01', 'editor-default.m3n']] as const
        const data = compressedSources(Object.fromEntries(entries.map(([, path]) => [path, source])))
        const hash = createHash('sha256').update(data).digest('hex').slice(0, 16)
        const fileName = `assets/${hash}-scores.json.gz`
        const catalog = JSON.parse(String(catalogAsset.source))
        delete bundle[catalog.bundles.sources.url.slice(base.length)]
        catalogAsset.source = JSON.stringify({
          scores: entries.map(([slug, sourcePath]) => ({
            ...scoreMetadataFromSource(slug, source), sourcePath,
            titleSortKey: 'muluduquceshi', searchText: '目录读取测试 muluduquceshi', modifiedAt: 0,
            category: { id: 'exercise', title: '测试练习', order: 0, itemOrder: 0 },
          })),
          bundles: { sources: { url: base + fileName, bytes: data.length } },
        })
        this.emitFile({ type: 'asset', fileName, source: data })
      },
    },
  }
}
