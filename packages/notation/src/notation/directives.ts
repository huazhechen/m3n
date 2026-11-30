/** Shared directive vocabulary. Text values are decoded only after strict validation. */
export const M3N_TEXT_METADATA = ['title', 'subtitle', 'singer', 'composer', 'lyricist', 'arranger', 'origin', 'copyright', 'note'] as const
export const M3N_TEXT_DIRECTIVES = new Set<string>([...M3N_TEXT_METADATA, 'text', 'expression'])
export const M3N_INFO_DIRECTIVES = new Set<string>([...M3N_TEXT_METADATA, 'transpose', 'equal-measures', 'order'])
export const M3N_INTERVAL_DIRECTIVES = new Set(['cresc', 'decres', 'dim', 'lg', '8va', '8vb', 'inst', 'accel', 'rit'])
export const M3N_DYNAMIC_DIRECTIVES = new Set(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'])
export const M3N_POSTFIX_DIRECTIVES = new Set(['arp', 'tr', 'prall', 'str', 'brk', 'tip', 'hold', 'fermata', 'breath', 'f1', 'f2', 'f3', 'f4', 'f5'])

export function decodeM3NText(raw: string): { value?: string; error?: string } {
  if (!raw.startsWith('"')) return { error: '文字值必须使用双引号' }
  let value = ''
  for (let index = 1; index < raw.length; index += 1) {
    const character = raw[index]!
    if (character === '"') return index === raw.length - 1 ? { value } : { error: '双引号结束后不能追加内容' }
    if (character === '\n' || character === '\r') return { error: '文字值不能跨行' }
    if (character === '\\') {
      const escaped = raw[++index]
      if (escaped !== '"' && escaped !== '\\') return { error: '文字值只支持 \\" 和 \\\\ 转义' }
      value += escaped
    } else value += character
  }
  return { error: '文字值缺少结束双引号' }
}

/** Exclusive end; malformed directives stop at their own line so later rows recover. */
export function m3nDirectiveEnd(source: string, start: number): number {
  let quoted = false
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index]
    if (character === '\n' || character === '\r') return index
    if (quoted && character === '\\' && source[index + 1] !== '\n' && source[index + 1] !== '\r') { index += 1; continue }
    if (character === '"') quoted = !quoted
    else if (!quoted && character === '}') return index + 1
  }
  return source.length
}
