import barlow from 'm3n-font:BarlowSemiCondensed-Medium.ttf'
import bravura from 'm3n-font:Bravura.ttf'
import { SCORE_LATIN_FONT, SCORE_MUSIC_FONT } from '@m3n/numbered-notation'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  getAppBaseInfo?: () => { SDKVersion?: string }
  getSystemInfoSync?: () => { SDKVersion?: string }
}

// loadFontFace is page-scoped by default. Each reader's Canvas must prepare
// its own fonts, even when the shared renderer module remains cached.
const pending = new WeakMap<CanvasRenderingContext2D, Promise<void>>()
const probes = [{ text: '\ue050', advance: .671 }, { text: '\ue0a2', advance: .422 }]

function sdkVersion() {
  try { return (wx.getAppBaseInfo?.() ?? wx.getSystemInfoSync?.())?.SDKVersion ?? '' }
  catch { return '' }
}

function supportsDataFonts(version: string) {
  const parts = version.split('.').map(Number)
  return !version || parts[0]! > 3 || parts[0] === 3 && (parts[1]! > 7 || parts[1] === 7 && parts[2]! >= 9)
}

function musicFontWidths(context: CanvasRenderingContext2D) {
  context.font = '100px ' + SCORE_MUSIC_FONT
  return probes.map(probe => context.measureText(probe.text).width)
}

export function prepareMiniFonts(context: CanvasRenderingContext2D) {
  const saved = pending.get(context)
  if (saved) return saved
  const version = sdkVersion()
  const request = (async () => {
    if (!supportsDataFonts(version)) throw new Error(`当前微信基础库 ${version} 不支持内嵌字体，请升级微信后重试。`)
    await Promise.all([
      [SCORE_LATIN_FONT, barlow, '500'], [SCORE_MUSIC_FONT, bravura, '400'],
    ].map(([family, data, weight]) => new Promise<void>((resolve, reject) => wx.loadFontFace({
      family, source: 'url("' + data + '")', scopes: ['native'], desc: { style: 'normal', weight },
      success: () => resolve(),
      fail: (result: { status?: string; errMsg?: string } = {}) => reject(new Error(`谱面字体 ${family} 加载失败：${result.status || result.errMsg || '未知原因'}。`)),
    }))))
    // Native registration can complete just after the JS success callback.
    // Confirm the actual Canvas selects Bravura instead of a missing-glyph box.
    let widths: number[] = []
    for (let attempt = 0; attempt < 10; attempt++) {
      widths = musicFontWidths(context)
      if (widths.every((width, index) => Math.abs(width - probes[index]!.advance * 100) < 1)) return
      await new Promise<void>(resolve => setTimeout(resolve, 16))
    }
    throw new Error(`音乐字体已加载但 Canvas 未生效（基础库 ${version || '未知'}，测量 ${widths.map(width => width.toFixed(1)).join('/')}，应为 67.1/42.2），请重试。`)
  })().catch(error => { pending.delete(context); throw error })
  pending.set(context, request)
  return request
}
