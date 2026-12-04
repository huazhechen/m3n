import type { InstrumentTone } from '@m3n/score-renderer/native-player'
import { manifest } from 'm3n-mini-audio'

declare const require: { async(path: string): Promise<{ read(tone: InstrumentTone): ArrayBuffer }> }

const pending = new Map<InstrumentTone, Promise<ArrayBuffer>>()
const crcTable = new Uint32Array(256)
for (let index = 0; index < crcTable.length; index++) {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  crcTable[index] = value >>> 0
}
function validate(data: ArrayBuffer, tone: InstrumentTone) {
  const asset = manifest[tone]
  if (data.byteLength !== asset.bytes || data.byteLength < 12) throw new Error('音源文件不完整，请重试。')
  const bytes = new Uint8Array(data)
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (((crc ^ 0xffffffff) >>> 0) !== asset.crc32 || tag(0) !== 'RIFF' || tag(8) !== 'sfbk'
    || new DataView(data).getUint32(4, true) !== bytes.length - 8) {
    throw new Error('音源校验失败，请重试。')
  }
  return data
}

/** Load the requested resource subpackage once per concurrent request and allow retry on failure. */
export function loadMiniTone(tone: InstrumentTone) {
  let request = pending.get(tone)
  if (!request) {
    request = Promise.resolve().then(() => tone === 'piano'
      ? require.async('../tone-piano/index.js')
      : require.async('../tone-instruments/index.js'))
      .then(module => validate(module.read(tone), tone))
      .catch(error => { throw new Error('音源加载失败，请检查网络后重试。', { cause: error }) })
      .finally(() => pending.delete(tone))
    pending.set(tone, request)
  }
  return request
}
