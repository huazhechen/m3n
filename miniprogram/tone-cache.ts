import type { InstrumentTone } from '@m3n/score-renderer/native-player'
import { cloud, manifest } from 'm3n-mini-audio'

type FileSystem = {
  readFileSync(path: string): ArrayBuffer
  writeFileSync(path: string, data: ArrayBuffer): void
  readdirSync(path: string): string[]
  unlinkSync(path: string): void
}
declare const wx: {
  env: { USER_DATA_PATH: string }
  getFileSystemManager(): FileSystem
  cloud?: {
    init(options: { env: string }): void
    downloadFile(options: { fileID: string; config: { env: string } }): Promise<{ tempFilePath: string; statusCode?: number }>
  }
}

const pending = new Map<InstrumentTone, Promise<ArrayBuffer>>()
let initialized = false
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value >>> 0
})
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
function remove(fs: FileSystem, path: string) {
  try { fs.unlinkSync(path) } catch { /* A missing or locked cache is harmless. */ }
}
async function download(tone: InstrumentTone) {
  const fs = wx.getFileSystemManager()
  const asset = manifest[tone]
  const name = 'm3n-tone-' + asset.file.slice('audio/'.length)
  const directory = wx.env.USER_DATA_PATH
  const path = directory + '/' + name
  try {
    return validate(fs.readFileSync(path), tone)
  } catch { remove(fs, path) }
  if (!cloud.env || !cloud.storageRoot) throw new Error('采样音源尚未配置云存储，可选择合成音色播放。')
  if (!wx.cloud) throw new Error('当前微信版本不支持云音源，请升级微信或选择合成音色。')
  if (!initialized) {
    wx.cloud.init({ env: cloud.env })
    initialized = true
  }
  let temporary: string | undefined
  try {
    const result = await wx.cloud.downloadFile({ fileID: cloud.storageRoot.replace(/\/$/, '') + '/' + asset.file, config: { env: cloud.env } })
    temporary = result.tempFilePath
    if (!temporary || (result.statusCode !== undefined && result.statusCode !== 200)) throw new Error('音源下载失败。')
    const data = validate(fs.readFileSync(temporary), tone)
    try {
      fs.writeFileSync(path, data)
      for (const file of fs.readdirSync(directory)) {
        if (file !== name && new RegExp(`^m3n-tone-${tone}-[a-f0-9]{24}\\.sf3$`).test(file)) remove(fs, directory + '/' + file)
      }
    } catch { /* Playback remains available when persistent storage is full. */ }
    return data
  } catch (error) {
    throw new Error('音源加载失败，请检查网络和云存储配置后重试。', { cause: error })
  } finally {
    if (temporary) remove(fs, temporary)
  }
}

/** Concurrent readers share a request. Failed loads can be retried immediately. */
export function loadMiniTone(tone: InstrumentTone) {
  let request = pending.get(tone)
  if (!request) {
    request = download(tone).finally(() => pending.delete(tone))
    pending.set(tone, request)
  }
  return request
}
