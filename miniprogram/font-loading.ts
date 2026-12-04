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
// Immutable copies of the same shipped TTFs, served with font/ttf and CORS.
const fontBase = 'https://cdn.jsdelivr.net/gh/huazhechen/m3n@5d54825094e5897b2c793ce25e3280678678e04f/packages/numbered-notation/src/font-assets/'
const faces = [
  { family: SCORE_LATIN_FONT, data: barlow, file: 'BarlowSemiCondensed-Medium.ttf', weight: '500' },
  { family: SCORE_MUSIC_FONT, data: bravura, file: 'Bravura.ttf', weight: '400' },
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

export function prepareMiniFonts(context: CanvasRenderingContext2D) {
  const saved = pending.get(context)
  if (saved) return saved
  const version = sdkVersion()
  const request = (async () => {
    const failures: string[] = []
    for (const inline of supportsDataFonts(version) ? [true, false] : [false]) {
      try {
        await Promise.all(faces.map(({ family, data, file, weight }) => new Promise<void>((resolve, reject) => wx.loadFontFace({
          family, source: 'url("' + (inline ? data : fontBase + file) + '")', scopes: ['native'], desc: { style: 'normal', weight },
          success: () => resolve(),
          fail: (result: { status?: string; errMsg?: string } = {}) => reject(new Error(`${family}：${result.status || result.errMsg || '未知原因'}`)),
        }))))
        // A successful callback alone does not establish native Canvas support.
        // Some Android clients accept inline data without activating its face.
        await verifyMusicFont(context)
        return
      } catch (error) {
        failures.push((inline ? '内嵌' : 'HTTPS') + '字体：' + (error instanceof Error ? error.message : String(error)))
      }
    }
    throw new Error(`谱面字体未生效（基础库 ${version || '未知'}；${failures.join('；')}），请检查网络后重试。`)
  })().catch(error => { pending.delete(context); throw error })
  pending.set(context, request)
  return request
}
