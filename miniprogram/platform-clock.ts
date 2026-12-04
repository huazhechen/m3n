// ES2017 syntax compilation does not supply newer built-in methods. Load exact
// polyfills before any shared parser, layout, or audio module is evaluated.
import 'core-js/actual/array/at.js'
import 'core-js/actual/array/find-last.js'
import 'core-js/actual/array/find-last-index.js'
import 'core-js/actual/string/at.js'
import 'core-js/actual/string/match-all.js'
import 'core-js/actual/object/from-entries.js'
import 'core-js/actual/typed-array/from.js'

declare const wx: { getPerformance?: () => { now?: () => number } }
const clock = typeof wx === 'undefined' ? undefined : wx.getPerformance?.()
export const performance = { now: () => clock?.now?.() ?? Date.now() }

// WeChat exposes base64 decoding through wx instead of the browser global.
export function atob(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let bits = 0
  let buffer = 0
  let result = ''
  for (const char of value.replace(/=+$/, '')) {
    const digit = alphabet.indexOf(char)
    if (digit < 0) continue
    buffer = (buffer << 6) | digit
    bits += 6
    if (bits >= 8) { bits -= 8; result += String.fromCharCode((buffer >>> bits) & 255) }
  }
  return result
}
