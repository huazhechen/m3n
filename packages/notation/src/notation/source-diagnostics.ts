import { M3N_INFO_DIRECTIVES as INFO_FIELDS } from './directives.js'
import { createScoreDiagnostic } from './diagnostics.js'
import type { M3NToken as Token } from './m3n-tokens.js'

export function lineMessage(token: Token, message: string) {
  const content = token.content ?? token.raw
  const name = attributeName(content)
  const code = token.kind === 'bar' ? 'M3N_SOURCE_REPEAT'
    : token.kind === 'note' || token.kind === 'group' ? 'M3N_SOURCE_PITCH'
      : token.kind === 'open-paren' || token.kind === 'close-paren' ? 'M3N_SOURCE_GROUPING'
        : token.kind !== 'attribute' ? 'M3N_SOURCE_SYNTAX'
          : INFO_FIELDS.has(name) ? 'M3N_SOURCE_METADATA'
            : name === 'key' ? 'M3N_SOURCE_KEY'
              : /^\d+\/\d+$/.test(content) ? 'M3N_SOURCE_METER'
                : /^\d+qpm$/i.test(content) || name === 'accel' || name === 'rit' ? 'M3N_SOURCE_TEMPO'
                  : /^(?:segno|ds|dc|fine|tocoda|coda)$/.test(content) ? 'M3N_SOURCE_REPEAT'
                    : name === 'chord' || content === 'arp' ? 'M3N_SOURCE_HARMONY'
                      : /^(?:ac|ap)\(/.test(content) ? 'M3N_SOURCE_GRACE'
                        : name === 'rest' ? 'M3N_SOURCE_MULTI_REST'
                          : 'M3N_SOURCE_DIRECTIVE'
  return createScoreDiagnostic({ code, message: `第 ${token.line} 行：${message}`, range: { start: token.start, end: token.end } })
}

export function sourceDiagnostic(code: string, message: string, range?: { start: number; end: number }, severity: 'error' | 'warning' = 'error') {
  return createScoreDiagnostic({ code, message, range, severity })
}

export function phraseDiagnostic(code: string, message: string, row: { start: number; text: string }, severity: 'error' | 'warning' = 'error') {
  return sourceDiagnostic(code, message, { start: row.start, end: row.start + row.text.length }, severity)
}

export function attributeName(content: string) {
  const equals = content.indexOf('=')
  return equals === -1 ? content : content.slice(0, equals)
}

