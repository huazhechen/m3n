import barlow, { metadata as barlowMetadata } from 'm3n-font:BarlowSemiCondensed-Medium.ttf'
import bravura, { metadata as bravuraMetadata } from 'm3n-font:Bravura.ttf'
import { SCORE_LATIN_FONT, SCORE_MUSIC_FONT } from '@m3n/numbered-notation'
import { miniCanvasFont } from './canvas-font.js'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  env?: { USER_DATA_PATH?: string }
  base64ToArrayBuffer?: (base64: string) => ArrayBuffer
  getFileSystemManager?: () => { writeFileSync(path: string, data: ArrayBuffer): void }
  createBufferURL?: (data: ArrayBuffer) => string
  revokeBufferURL?: (url: string) => void
  getAppBaseInfo?: () => { SDKVersion?: string; version?: string }
  getSystemInfoSync?: () => { SDKVersion?: string; version?: string; platform?: string; system?: string; model?: string }
  getDeviceInfo?: () => { platform?: string; system?: string; model?: string }
}

// Follow Tencent Kuikly’s packaged-font recipe: register both render scopes.
// App-level registration must finish before a native Canvas is created.
let registration: Promise<void> | undefined
const registrationStatus: Record<string, string> = {}
const offlineAttempts: { source: string; status: string; widths?: number[] }[] = []
let offlineRecovery: Promise<void> | undefined
const pending = new WeakMap<CanvasRenderingContext2D, Promise<void>>()
const probes = [{ text: '\ue050', advance: .671 }, { text: '\ue0a2', advance: .422 }]
const faces = [
  { family: SCORE_LATIN_FONT, data: barlow, weight: '500', metadata: barlowMetadata },
  { family: SCORE_MUSIC_FONT, data: bravura, weight: '400', metadata: bravuraMetadata },
]

function sdkVersion() {
  try { return (wx.getAppBaseInfo?.() ?? wx.getSystemInfoSync?.())?.SDKVersion ?? '' }
  catch { return '' }
}

function supportsDataFonts(version: string) {
  const parts = version.split('.').map(Number)
  return !version || parts[0]! > 3 || parts[0] === 3 && (parts[1]! > 7 || parts[1] === 7 && parts[2]! >= 9)
}

function musicFontWidths(context: CanvasRenderingContext2D) {
  // Reassigning the same font may retain a previously resolved fallback face.
  context.font = '10px sans-serif'
  context.font = miniCanvasFont(SCORE_MUSIC_FONT, 100)
  return probes.map(probe => context.measureText(probe.text).width)
}

async function verifyMusicFont(context: CanvasRenderingContext2D) {
  let widths: number[] = []
  for (let attempt = 0; attempt < 20; attempt++) {
    widths = musicFontWidths(context)
    if (widths.every((width, index) => Math.abs(width - probes[index]!.advance * 100) < 1)) return
    await new Promise<void>(resolve => setTimeout(resolve, 25))
  }
  throw new Error('Canvas 测量 ' + widths.map(width => width.toFixed(1)).join('/') + '，应为 67.1/42.2')
}

export function registerMiniFonts() {
  if (registration) return registration
  const version = sdkVersion()
  registration = (async () => {
    if (!supportsDataFonts(version)) throw new Error(`基础库 ${version} 不支持包内字体，请升级微信后重试。`)
    for (const face of faces) registrationStatus[face.family] = 'loading'
    const errors = await Promise.all(faces.map(({ family, data, weight }) => new Promise<string>(resolve => wx.loadFontFace({
      family, source: 'url("' + data + '")', global: true, scopes: ['webview', 'native'], desc: { style: 'normal', weight },
      success: (result: { status?: string } = {}) => { registrationStatus[family] = result.status || 'success'; resolve('') },
      fail: (result: { status?: string; errMsg?: string } = {}) => {
        registrationStatus[family] = result.status || result.errMsg || '未知原因'
        resolve(`${family}：${registrationStatus[family]}`)
      },
    }))))
    const failures = errors.filter(Boolean)
    if (failures.length) throw new Error('包内字体加载失败：' + failures.join('；'))
  })().catch(error => { registration = undefined; throw error })
  return registration
}

/** Alternate local transports for native engines which accept a Data URL without applying it.
 * These are compatibility probes, not documented guarantees of loadFontFace support.
 * Only a successful measurement enables rendering. No HTTP resource is requested.
 */
async function recoverOfflineFonts(context: CanvasRenderingContext2D) {
  if (offlineRecovery) {
    await offlineRecovery
    return verifyMusicFont(context)
  }
  const request = (async () => {
    offlineAttempts.length = 0
    if (!wx.base64ToArrayBuffer) throw new Error('设备缺少本地字体解码接口')
    const buffers = faces.map(face => wx.base64ToArrayBuffer!(face.data.slice(face.data.indexOf(',') + 1)))
    for (const kind of ['file', 'buffer'] as const) {
      const attempt: typeof offlineAttempts[number] = { source: kind === 'file' ? '微信本地 TTF 文件' : '微信内存 URL', status: '' }
      offlineAttempts.push(attempt)
      const urls: string[] = []
      let verified = false
      try {
        if (kind === 'file') {
          const root = wx.env?.USER_DATA_PATH
          const fs = wx.getFileSystemManager?.()
          if (!root || !fs?.writeFileSync) throw new Error('本地文件接口不可用')
          for (let index = 0; index < faces.length; index++) {
            // Bind the path to the actual font bytes so a changed subset cannot hit an old registration.
            let hash = 2166136261
            for (const byte of new Uint8Array(buffers[index]!)) hash = Math.imul(hash ^ byte, 16777619) >>> 0
            const path = root + '/m3n-font-' + hash.toString(16) + '.ttf'
            fs.writeFileSync(path, buffers[index]!)
            urls.push(path)
          }
        } else {
          if (!wx.createBufferURL) throw new Error('内存 URL 接口不可用')
          for (const bytes of buffers) {
            const url = wx.createBufferURL(bytes)
            // WeChat's local URL schemes may look like HTTP but never name a public host.
            if (!/^(?:wxfile:|wxblob:|blob:|https?:\/\/(?:usr|tmp)\/)/.test(url)) {
              wx.revokeBufferURL?.(url)
              throw new Error('内存 URL 不是微信本地资源')
            }
            urls.push(url)
          }
        }
        const results = await Promise.all(faces.map((face, index) => new Promise<string>(resolve => {
          let done = false
          const finish = (status: string) => {
            if (done) return
            done = true
            clearTimeout(timeout)
            resolve(face.family + '=' + status)
          }
          const timeout = setTimeout(() => finish('注册超时'), 2500)
          try {
            wx.loadFontFace({
              family: face.family, source: 'url("' + urls[index] + '")', global: true,
              scopes: ['native'], desc: { style: 'normal', weight: face.weight },
              success: (result: { status?: string } = {}) => finish(result.status || 'success'),
              fail: (result: { status?: string; errMsg?: string } = {}) => finish(result.errMsg || result.status || '注册失败'),
            })
          } catch (error) { finish(error instanceof Error ? error.message : String(error)) }
        })))
        attempt.status = results.join('；')
        // Also measure after a failed/late callback: callback status alone is not authoritative.
        await verifyMusicFont(context)
        attempt.widths = musicFontWidths(context)
        attempt.status += '；字宽通过'
        verified = true
        return
      } catch (error) {
        attempt.widths = musicFontWidths(context)
        attempt.status += (attempt.status ? '；' : '') + (error instanceof Error ? error.message : String(error))
      } finally {
        if (kind === 'buffer' && !verified) for (const url of urls) {
          try { wx.revokeBufferURL?.(url) } catch { /* Failed probes own no live font. */ }
        }
      }
    }
    throw new Error('纯本地字体来源均未通过原生字宽校验')
  })()
  offlineRecovery = request
  try { await request } catch (error) { offlineRecovery = undefined; throw error }
}

export function prepareMiniFonts(context: CanvasRenderingContext2D) {
  const saved = pending.get(context)
  if (saved) return saved
  const request = (async () => {
    await registerMiniFonts()
    try { await verifyMusicFont(context) }
    catch (error) {
      // Preserve the useful original widths on devices without local transport APIs.
      if (!wx.base64ToArrayBuffer) throw error
      await recoverOfflineFonts(context)
    }
  })().catch(error => {
    pending.delete(context)
    registration = undefined
    throw new Error(`包内字体未生效（基础库 ${sdkVersion() || '未知'}；${error instanceof Error ? error.message : String(error)}），请重试。`)
  })
  pending.set(context, request)
  return request
}

/** Capture evidence without changing rendering or making any network request. */
export function inspectMiniFonts(context?: CanvasRenderingContext2D) {
  let base: { SDKVersion?: string; version?: string } = {}
  let device: { platform?: string; system?: string; model?: string } = {}
  try { base = wx.getAppBaseInfo?.() ?? wx.getSystemInfoSync?.() ?? {} } catch { /* Optional diagnostics. */ }
  try { device = wx.getDeviceInfo?.() ?? wx.getSystemInfoSync?.() ?? {} } catch { /* Optional diagnostics. */ }
  const canvas: { requested: string; selected: string; widths: number[] }[] = []
  if (context) {
    const saved = context.font
    try {
      for (const font of [miniCanvasFont(SCORE_MUSIC_FONT, 100), '100px "' + SCORE_MUSIC_FONT + '"', '100px ' + SCORE_MUSIC_FONT]) {
        context.font = font
        canvas.push({ requested: font, selected: context.font, widths: probes.map(probe => context.measureText(probe.text).width) })
      }
    } finally { context.font = saved }
  }
  return { sdk: base.SDKVersion || '未知', wechat: base.version || '未知', ...device, registration: { ...registrationStatus }, canvas, offline: offlineAttempts.map(attempt => ({ ...attempt })) }
}

// Diagnostic consumers reuse the exact package bytes without invoking registration.
export function miniFontSources() { return faces.map(face => ({ ...face })) }
