import barlow from 'm3n-font:BarlowSemiCondensed-Medium.ttf'
import bravura from 'm3n-font:Bravura.ttf'
import { SCORE_LATIN_FONT, SCORE_MUSIC_FONT } from '@m3n/numbered-notation'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  getAppBaseInfo?: () => { SDKVersion?: string }
  getSystemInfoSync?: () => { SDKVersion?: string }
}

// Follow Tencent Kuikly’s packaged-font recipe: register both render scopes.
// App-level registration must finish before a native Canvas is created.
let registration: Promise<void> | undefined
const pending = new WeakMap<CanvasRenderingContext2D, Promise<void>>()
const probes = [{ text: '\ue050', advance: .671 }, { text: '\ue0a2', advance: .422 }]
const faces = [
  { family: SCORE_LATIN_FONT, data: barlow, weight: '500' },
  { family: SCORE_MUSIC_FONT, data: bravura, weight: '400' },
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
  context.font = '100px "' + SCORE_MUSIC_FONT + '"'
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
    const errors = await Promise.all(faces.map(({ family, data, weight }) => new Promise<string>(resolve => wx.loadFontFace({
      family, source: 'url("' + data + '")', global: true, scopes: ['webview', 'native'], desc: { style: 'normal', weight },
      success: () => resolve(''),
      fail: (result: { status?: string; errMsg?: string } = {}) => resolve(`${family}：${result.status || result.errMsg || '未知原因'}`),
    }))))
    const failures = errors.filter(Boolean)
    if (failures.length) throw new Error('包内字体加载失败：' + failures.join('；'))
  })().catch(error => { registration = undefined; throw error })
  return registration
}

export function prepareMiniFonts(context: CanvasRenderingContext2D) {
  const saved = pending.get(context)
  if (saved) return saved
  const request = (async () => {
    await registerMiniFonts()
    await verifyMusicFont(context)
  })().catch(error => {
    pending.delete(context)
    registration = undefined
    throw new Error(`包内字体未生效（基础库 ${sdkVersion() || '未知'}；${error instanceof Error ? error.message : String(error)}），请重试。`)
  })
  pending.set(context, request)
  return request
}
