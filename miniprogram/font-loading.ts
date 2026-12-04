import { metadata as barlowMetadata } from 'm3n-font:BarlowSemiCondensed-Medium.ttf'
import { metadata as bravuraMetadata } from 'm3n-font:Bravura.ttf'
import { SCORE_LATIN_FONT, SCORE_MUSIC_FONT } from '@m3n/numbered-notation'
import { miniCanvasFont } from './canvas-font.js'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  getAppBaseInfo?: () => { SDKVersion?: string; version?: string }
  getSystemInfoSync?: () => { SDKVersion?: string; version?: string; platform?: string; system?: string; model?: string }
  getDeviceInfo?: () => { platform?: string; system?: string; model?: string }
}

// Register from App startup before creating native Canvas contexts.
let registration: Promise<void> | undefined
const registrationStatus: Record<string, string> = {}
const pending = new WeakMap<CanvasRenderingContext2D, Promise<void>>()
const probes = [{ text: '\ue050', advance: .671 }, { text: '\ue0a2', advance: .422 }]
const faces = [
  { family: SCORE_LATIN_FONT, file: 'BarlowSemiCondensed-Medium.ttf', weight: '500', metadata: barlowMetadata },
  { family: SCORE_MUSIC_FONT, file: 'Bravura.ttf', weight: '400', metadata: bravuraMetadata },
].map(face => ({ ...face, url: 'https://score.cheesefans.com/fonts/' + face.file + '?v=' + face.metadata.fnv1a }))

/** Native engines may round advances to whole pixels (67/42 on Android). */
export function miniMusicWidthsMatch(widths: readonly number[]) {
  return widths.length === probes.length && widths.every((width, index) =>
    Number.isFinite(width) && Math.abs(width - probes[index]!.advance * 100) <= 0.5 + 1e-6)
}

function sdkVersion() {
  try { return (wx.getAppBaseInfo?.() ?? wx.getSystemInfoSync?.())?.SDKVersion ?? '' }
  catch { return '' }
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
    if (miniMusicWidthsMatch(widths)) return
    await new Promise<void>(resolve => setTimeout(resolve, 25))
  }
  throw new Error('Canvas 测量 ' + widths.map(width => width.toFixed(1)).join('/') + '，应为 67.1/42.2')
}

export function registerMiniFonts() {
  if (registration) return registration
  registration = (async () => {
    for (const face of faces) registrationStatus[face.family] = 'loading'
    const errors = await Promise.all(faces.map(({ family, url, weight }) => new Promise<string>(resolve => {
      let done = false
      const finish = (status: string, failed: boolean) => {
        if (done) return
        done = true
        clearTimeout(timer)
        registrationStatus[family] = status
        resolve(failed ? `${family}：${status}` : '')
      }
      const timer = setTimeout(() => finish('注册超时（10000ms）', true), 10000)
      try {
        wx.loadFontFace({
          family, source: 'url("' + url + '")', global: true, scopes: ['webview', 'native'], desc: { style: 'normal', weight },
          success: (result: { status?: string } = {}) => finish(result.status || 'success', false),
          fail: (result: { status?: string; errMsg?: string } = {}) => finish(result.errMsg || result.status || '未知原因', true),
        })
      } catch (error) { finish(error instanceof Error ? error.message : String(error), true) }
    })))
    const failures = errors.filter(Boolean)
    if (failures.length) throw new Error('字体加载失败：' + failures.join('；'))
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
    throw new Error(`字体未生效（基础库 ${sdkVersion() || '未知'}；${error instanceof Error ? error.message : String(error)}），请重试。`)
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
  return { sdk: base.SDKVersion || '未知', wechat: base.version || '未知', ...device, registration: { ...registrationStatus }, canvas, sources: faces.map(({ family, url }) => ({ family, url })) }
}

// Diagnostic consumers share the versioned first-party sources without registering them.
export function miniFontSources() { return faces.map(face => ({ ...face })) }
