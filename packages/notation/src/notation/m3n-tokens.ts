import { m3nDirectiveEnd } from './directives.js'

export type M3NTokenKind = 
  | 'space'
  | 'comment'
  | 'attribute'
  | 'bar'
  | 'open-paren'
  | 'close-paren'
  | 'group'
  | 'note'
  | 'unknown'

export type M3NToken = {
  kind: M3NTokenKind
  raw: string
  line: number
  column: number
  start: number
  end: number
  content?: string
}

const BAR_PATTERN = /^(?::\|\|\||:\|\|:|:\|\||\|\|:|\|\|\||\|\||\|)/
const NOTE_PATTERN = /^[0-7X][#b=ed^.~]*/

/** Tokenize source without assigning syntactic or musical meaning to tokens. */
export function tokenizeM3N(source: string): M3NToken[] {
  const tokens: M3NToken[] = []
  let index = 0
  let line = 1
  let column = 1

  const push = (kind: M3NTokenKind, raw: string, content?: string) => {
    tokens.push({ kind, raw, line, column, start: index, end: index + raw.length, content })
    const parts = raw.split('\n')
    line += parts.length - 1
    column = parts.length > 1 ? (parts.at(-1)?.length ?? 0) + 1 : column + raw.length
    index += raw.length
  }

  while (index < source.length) {
    const rest = source.slice(index)
    const space = /^\s+/.exec(rest)?.[0]
    if (space) { push('space', space); continue }
    if (rest[0] === '\\') { push('unknown', rest.slice(0, rest[1] && rest[1] !== '\n' && rest[1] !== '\r' ? 2 : 1)); continue }
    if (rest.startsWith('//')) {
      const end = rest.indexOf('\n')
      push('comment', end === -1 ? rest : rest.slice(0, end))
      continue
    }
    if (rest.startsWith('{')) {
      const end = m3nDirectiveEnd(source, index)
      const raw = source.slice(index, end)
      if (raw.endsWith('}')) push('attribute', raw, raw.slice(1, -1))
      else push('unknown', raw)
      continue
    }
    const bar = BAR_PATTERN.exec(rest)?.[0]
    if (bar) { push('bar', bar); continue }
    if (rest[0] === '(') { push('open-paren', '('); continue }
    if (rest[0] === ')') { push('close-paren', ')'); continue }
    if (rest[0] === '[') {
      const end = rest.indexOf(']')
      if (end !== -1) {
        const suffix = /^(?:\^*)(?:\.*)(?:~?)/.exec(rest.slice(end + 1))?.[0] ?? ''
        push('group', rest.slice(0, end + 1 + suffix.length))
      } else {
        const raw = /^[^\s|{}()]*/.exec(rest)?.[0] || '['
        push('unknown', raw)
      }
      continue
    }
    const note = NOTE_PATTERN.exec(rest)?.[0]
    if (note) { push('note', note); continue }
    const unknown = /^[^\s|{}()[\]\\]+/.exec(rest)?.[0] ?? rest.charAt(0)
    push('unknown', unknown)
  }

  return tokens
}
