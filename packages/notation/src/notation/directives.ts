import { parseHarmonySymbol } from './harmony-syntax.js'

export type M3NDirectiveDefinition = {
  name: string
  category: 'information' | 'state' | 'position' | 'interval' | 'postfix' | 'navigation'
  parameter: 'text' | 'integer' | 'positive-integer' | 'boolean' | 'order' | 'key' | 'chord' | 'display' | 'none'
  contexts: readonly ('header' | 'melody' | 'bass')[]
  examples: readonly string[]
  canonical?: string
  attachment?: { position: 'before' | 'after'; targets: readonly ('note' | 'chord')[] }
}

export const M3N_TEXT_METADATA = ['title', 'subtitle', 'singer', 'composer', 'lyricist', 'arranger', 'origin', 'copyright', 'note'] as const
const music = ['melody', 'bass'] as const
const opening = ['header', 'melody'] as const
const definition = (name: string, category: M3NDirectiveDefinition['category'], parameter: M3NDirectiveDefinition['parameter'], contexts: M3NDirectiveDefinition['contexts'], examples = [name], canonical?: string, attachment?: M3NDirectiveDefinition['attachment']): M3NDirectiveDefinition => ({ name, category, parameter, contexts, examples, canonical, attachment })

/** Vocabulary, parameter forms, scope and canonical aliases shared by all syntax consumers. */
export const M3N_DIRECTIVE_DEFINITIONS: readonly M3NDirectiveDefinition[] = [
  ...M3N_TEXT_METADATA.map(name => definition(name, 'information', 'text', ['header'], [`${name}=""`])),
  definition('transpose', 'information', 'integer', ['header'], ['transpose=0']),
  definition('equal-measures', 'information', 'boolean', ['header'], ['equal-measures=true', 'equal-measures=false']),
  definition('order', 'information', 'order', ['header'], ['order=']),
  definition('key', 'state', 'key', opening, ['key=C']),
  definition('text', 'position', 'text', music, ['text=""']),
  definition('expression', 'position', 'text', music, ['expression=""']),
  definition('chord', 'position', 'chord', ['melody'], ['chord=C']),
  definition('rest', 'position', 'positive-integer', music, ['rest=2']),
  definition('interlude', 'position', 'none', ['melody']),
  definition('br', 'position', 'none', ['melody']),
  ...['cresc', 'decres', 'dim'].map(name => definition(name, 'interval', 'display', music, [name, `${name}=text`], name === 'dim' ? 'decres' : undefined)),
  ...['lg', '8va', '8vb', 'inst'].map(name => definition(name, 'interval', 'none', music)),
  ...['accel', 'rit'].map(name => definition(name, 'interval', 'positive-integer', ['melody'], [`${name}=${name === 'accel' ? 120 : 80}`])),
  ...['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'].map(name => definition(name, 'state', 'none', music)),
  ...['arp', 'tr', 'prall', 'str', 'brk', 'tip', 'hold', 'fermata', 'breath', 'f1', 'f2', 'f3', 'f4', 'f5'].map(name => definition(name, 'postfix', 'none', music, [name], undefined, { position: 'after', targets: name === 'arp' ? ['chord'] : ['note', 'chord'] })),
  definition('sfz', 'position', 'none', music, ['sfz'], undefined, { position: 'before', targets: ['note', 'chord'] }),
  ...['segno', 'ds', 'dc', 'fine', 'tocoda', 'coda'].map(name => definition(name, 'navigation', 'none', ['melody'])),
]
export const m3nDirectiveDefinitions = new Map(M3N_DIRECTIVE_DEFINITIONS.map(definition => [definition.name, definition]))
export const M3N_TEXT_DIRECTIVES = new Set(M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.parameter === 'text').map(definition => definition.name))
export const M3N_INFO_DIRECTIVES = new Set(M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.category === 'information').map(definition => definition.name))
export const M3N_INTERVAL_DIRECTIVES = new Set(M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.category === 'interval').map(definition => definition.name))
export const M3N_DYNAMIC_DIRECTIVES = new Set(M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.category === 'state' && definition.parameter === 'none').map(definition => definition.name))
export const M3N_POSTFIX_DIRECTIVES = new Set(M3N_DIRECTIVE_DEFINITIONS.filter(definition => definition.category === 'postfix').map(definition => definition.name))

/** Scalar parameter rules. Order entries and musical placement require domain validation. */
export function isM3NDirectiveParameterValid(name: string, value: string | undefined): boolean {
  const parameter = m3nDirectiveDefinitions.get(name)?.parameter
  switch (parameter) {
    case 'text': return !decodeM3NText(value ?? '').error
    case 'integer': return /^-?\d+$/.test(value ?? '')
    case 'positive-integer': return /^\d+$/.test(value ?? '') && Number.isSafeInteger(Number(value)) && Number(value) > 0
    case 'boolean': return value === 'true' || value === 'false'
    case 'key': {
      const keys = (value ?? '').split(',')
      return keys.every(key => (keys.length > 1
        ? /^([A-G](?:#|b)?)(dor|phr|lyd|mix|m|loc)?[0-8]?$/
        : /^([A-G](?:#|b)?)(dor|phr|lyd|mix|m|loc)?$/).test(key.trim()))
    }
    case 'chord': return !!parseHarmonySymbol(value ?? '')
    case 'display': return value === undefined || value === 'text'
    case 'none': return value === undefined
    case 'order': return true // Names, visits and transposition depend on the section graph.
    default: return false
  }
}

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
