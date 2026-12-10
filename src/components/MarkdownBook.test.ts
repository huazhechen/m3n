import { describe, expect, it } from 'vitest'
import { documentSections, documentationLocation, flattenDocumentSections } from '../lib/docs-navigation'
import { escapeTableCodePipes } from '../lib/markdown-table'

describe('MarkdownBook navigation', () => {
  it('maps old guide and manual links into one guide while preserving section anchors', () => {
    expect(documentationLocation('?doc=guide', '')).toEqual({ search: '', hash: '' })
    expect(documentationLocation('?doc=manual', '')).toEqual({ search: '', hash: '#完整语法参考' })
    expect(documentationLocation('?mode=compact&page=old&doc=manual', '#12-节奏')).toEqual({ search: '?mode=compact', hash: '#12-节奏' })
  })

  it('groups third-level headings below their second-level section', () => {
    expect(documentSections('# Title\n\n## 时值\n\n### 八分音符\n\n### 八分音符\n\n## 调号')).toEqual([
      {
        id: '时值',
        title: '时值',
        children: [
          { id: '八分音符', title: '八分音符', children: [] },
          { id: '八分音符-2', title: '八分音符', children: [] },
        ],
      },
      { id: '调号', title: '调号', children: [] },
    ])
  })

  it('keeps nested reference chapters navigable and ignores headings inside code fences', () => {
    const source = '# Guide\n## Reference\n### Rhythm\n#### Durations\n```text\n## Example text\n```\n##### Dots\n## Next'
    const sections = documentSections(source)
    expect(sections[0].children[0].children[0].children[0].id).toBe('dots')
    expect(flattenDocumentSections(sections).map(heading => heading.id)).toEqual(['reference', 'rhythm', 'durations', 'dots', 'next'])
  })

  it('escapes pipes in inline code inside Markdown tables', () => {
    expect(escapeTableCodePipes('| 写法 | 含义 |\n| --- | --- |\n| `:|||` | 结束线 |')).toBe(
      '| 写法 | 含义 |\n| --- | --- |\n| `:\\|\\|\\|` | 结束线 |',
    )
  })

  it('leaves pre-escaped pipes, ordinary text, and fenced code unchanged', () => {
    expect(escapeTableCodePipes('| 写法 | 含义 |\n| --- | --- |\n| `\\|` | 小节线 |\n\n`|||`\n\n```m3n\n`|||`\n```')).toBe(
      '| 写法 | 含义 |\n| --- | --- |\n| `\\|` | 小节线 |\n\n`|||`\n\n```m3n\n`|||`\n```',
    )
  })
})
