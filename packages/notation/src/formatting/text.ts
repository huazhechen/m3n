import { m3nDirectiveEnd } from '../notation/directives.js'

export function splitInlineComment(line: string) {
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '{') { index = m3nDirectiveEnd(line, index) - 1; continue }
    if (line.startsWith('//', index)) return { content: line.slice(0, index), comment: line.slice(index).trimEnd() }
  }
  return { content: line, comment: '' }
}

export function appendComment(content: string, comment: string) {
  return comment ? `${content}${content ? '  ' : ''}${comment}` : content
}

/** Transform syntax outside brace values and comments; literal text is never music. */
export function mapLiteralSafe(source: string, transform: (value: string) => string, lyric = false) {
  const { content, comment } = splitInlineComment(source)
  let result = ''
  let start = 0
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]
    const end = character === '{' ? m3nDirectiveEnd(content, index)
      : lyric && character === '(' && content.indexOf(')', index) >= 0 ? content.indexOf(')', index) + 1 : undefined
    if (end === undefined) continue
    result += transform(content.slice(start, index)) + content.slice(index, end)
    start = end
    index = end - 1
  }
  result += transform(content.slice(start))
  return appendComment(result.trimEnd(), comment)
}
