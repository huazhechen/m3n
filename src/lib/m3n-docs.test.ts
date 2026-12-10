import { describe, expect, it } from 'vitest'
import guide from '../../docs/GUIDE.md?raw'
import manual from '../../docs/MANUAL.md?raw'
import { analyzeM3N } from '@m3n/notation'
import { documentSections, flattenDocumentSections } from './docs-navigation'

function m3nExamples(markdown: string) {
  return [...markdown.matchAll(/```m3n\r?\n([\s\S]*?)```/g)].map((match) => match[1].trim())
}

describe('documented M3N examples', () => {
  // Resource integrity only; functional editor tests use a synthetic starter.
  it('ships valid standalone editor examples', () => {
    const examples = import.meta.glob<string>('../examples/*.m3n', { query: '?raw', import: 'default', eager: true })
    expect(Object.keys(examples).length).toBeGreaterThan(0)
    for (const [path, source] of Object.entries(examples)) expect(analyzeM3N(source).diagnostics, path).toEqual([])
  })

  for (const [name, markdown] of [['GUIDE', guide]] as const) {
    it(`${name} code blocks conform to the validator`, () => {
      const failures = m3nExamples(markdown)
        .map((source, index) => ({
          index: index + 1,
          diagnostics: analyzeM3N(source).diagnostics,
        }))
        .filter((result) => result.diagnostics.length > 0)
      expect(failures).toEqual([])
    })
  }
})

describe('documentation links', () => {
  it('resolves section links to headings in the application', () => {
    const documents = { GUIDE: guide, MANUAL: manual }
    for (const [name, markdown] of Object.entries(documents)) {
      for (const match of markdown.matchAll(/\]\((?:(HOME|GUIDE|MANUAL)\.md)?#([^)]*)\)/g)) {
        const target = match[1] ?? name
        const headings = flattenDocumentSections(documentSections(documents[target as keyof typeof documents]))
        expect(headings.map(heading => heading.id), `${name}: ${match[0]}`)
          .toContain(decodeURIComponent(match[2]))
      }
    }
  })
})
