import type { Plugin } from 'vite'

// Functional document tests exercise the real MarkdownBook/editor/player with
// two short synthetic examples. The complete shipped manuals remain covered by
// m3n-docs.test.ts; their size must not multiply every browser interaction.
export function e2eDocumentFixtures(): Plugin {
  return {
    name: 'e2e-document-fixtures',
    enforce: 'pre',
    load(id) {
      const name = /\/docs\/(GUIDE|MANUAL)\.md\?raw$/.exec(id)?.[1]
      if (!name) return
      const title = name === 'GUIDE' ? 'M3N 入门指南' : 'M3N 手册'
      const markdown = `# ${title}\n\n[M3N 手册](MANUAL.md)\n\n## 播放示例\n\n`
        + '```m3n\n{title="示例甲"}{4/4}{240qpm}\nN: 1 2 3 4 |||\n```\n\n'
        + '## 第二个示例\n\n```m3n\n{title="示例乙"}{4/4}\nN: 4 3 2 1 |||\n```\n'
      return `export default ${JSON.stringify(markdown)}`
    },
  }
}
