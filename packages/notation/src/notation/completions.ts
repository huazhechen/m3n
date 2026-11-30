import { M3N_DIRECTIVE_DEFINITIONS, M3N_INTERVAL_DIRECTIVES } from './directives.js'
import { m3nIntervalCloseIndex } from './intervals.js'
import { tokenizeM3N } from './m3n-tokens.js'
import { parseM3NSyntaxTree } from './syntax-tree.js'

export type M3NCompletion = { label: string; insert: string; cursorOffset?: number }

/** Pure completion vocabulary shared by editors; offsets use source UTF-16 positions. */
export function m3nDirectiveCompletions(source: string, position: number): M3NCompletion[] {
  const prefix = source.slice(0, position)
  const start = prefix.lastIndexOf('{')
  const input = prefix.slice(start + 1)
  if (start < 0 || /[}\r\n]/.test(input)) return []
  const token = tokenizeM3N(prefix).at(-1)
  if (token?.raw.startsWith('{') && token.start !== start && token.end === position) return []
  const tree = parseM3NSyntaxTree(source.slice(0, start))
  if (input.startsWith('order=')) {
    const sections = [...new Set(parseM3NSyntaxTree(source).lines.filter(line => line.kind === 'section').map(line => line.raw.replace(/^\s*===\s*/, '').replace(/\{br\}\s*$/, '').trim()).filter(Boolean))]
    const before = input.slice(0, Math.max(input.lastIndexOf(',') + 1, 6))
    return sections.map(name => ({ label: `${before}${name}`, insert: `${before}${name}}` }))
  }
  const active: Array<{name: string}> = []
  for (const directive of tree.directives) {
    if (directive.closing) {
      const index = m3nIntervalCloseIndex(active, directive.name)
      if (index >= 0) active.splice(index, 1)
    } else if (M3N_INTERVAL_DIRECTIVES.has(directive.name)) active.push({ name: directive.name })
  }
  const closing = [...new Set(active.map(interval => interval.name))].filter(name => m3nIntervalCloseIndex(active, name) >= 0)
  const context = parseM3NSyntaxTree(source).lines.find(line => line.start <= start && start <= line.end)?.row?.kind ?? 'header'
  const labels = [
    ...M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.contexts.some(allowed => allowed === context)).flatMap(definition => definition.examples),
    ...(['header', 'melody'].includes(context) ? ['4/4', '6/8', '120qpm'] : []),
    ...(active.length ? ['/', ...closing.map(name => `/${name}`)] : []),
  ]
  return labels.map(label => ({ label, insert: `${label}}`, ...(label.endsWith('""') ? { cursorOffset: label.length - 1 } : {}) }))
}
