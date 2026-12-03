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
