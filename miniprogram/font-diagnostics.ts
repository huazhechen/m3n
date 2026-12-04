import { miniFontSources } from './font-loading.js'
import tinyData, { metadata as tinyMetadata } from 'm3n-probe:M3NProbeTiny.ttf'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  base64ToArrayBuffer?: (data: string) => ArrayBuffer
  getAppBaseInfo?: () => Record<string, unknown>
  getDeviceInfo?: () => Record<string, unknown>
  getWindowInfo?: () => Record<string, unknown>
  getSystemInfoSync?: () => Record<string, unknown>
}
type DiagnosticCanvas = { width: number; height: number; getContext(type: '2d'): CanvasRenderingContext2D }
type Observer = { log(line: string): void; cancelled(): boolean }
export type CanvasProvider = (kind: 'page' | 'component') => Promise<DiagnosticCanvas>
const characters = ['\ue050', '\ue0a2']
const expected = [67.1, 42.2]

/** Four comparisons, using issue #27's raw Data URL and native scope. */
export async function runFontDiagnostics(acquire: CanvasProvider, observer: Observer) {
  const start = Date.now()
  const check = () => { if (observer.cancelled()) throw new Error('诊断已取消') }
  const log = (label: string, data: unknown) => {
    if (!observer.cancelled()) observer.log(`+${Date.now() - start}ms ${label} ${JSON.stringify(data)}`)
  }
  const info = (read: (() => Record<string, unknown>) | undefined) => {
    try { return read?.() ?? {} } catch { return {} }
  }
  const app = info(wx.getAppBaseInfo ?? wx.getSystemInfoSync)
  const device = info(wx.getDeviceInfo ?? wx.getSystemInfoSync)
  const ratio = Number(info(wx.getWindowInfo ?? wx.getSystemInfoSync).pixelRatio) || 1
  log('环境', { wechat: app.version, sdk: app.SDKVersion, platform: device.platform, system: device.system, model: device.model, dpr: ratio })
  const full = miniFontSources().find(face => face.family === 'Bravura')!
  const faces = [
    { label: '完整字体', family: full.family, data: full.data, metadata: full.metadata },
    { label: '两字形子集', family: 'M3NProbeTiny', data: tinyData, metadata: tinyMetadata },
  ]
  log('设置', { source: 'data:font/ttf;charset=utf-8;base64', scopes: ['native'], font: '400 100px <family>', expected, contextAfterLoad: true })
  for (const face of faces) {
    check()
    const base64 = face.data.slice(face.data.indexOf(',') + 1)
    let bytesMatch: boolean | string = '解码接口不可用'
    if (wx.base64ToArrayBuffer) {
      const bytes = new Uint8Array(wx.base64ToArrayBuffer(base64))
      let hash = 2166136261
      for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
      bytesMatch = bytes.length === face.metadata.bytes && hash.toString(16) === face.metadata.fnv1a
    }
    log(face.label, { family: face.family, ...face.metadata, bytesMatch })
    const result = await new Promise<{ status: string; detail?: unknown }>(resolve => {
      let done = false
      const finish = (status: string, detail?: unknown) => {
        if (!done) { done = true; clearTimeout(timer); resolve({ status, detail }) }
      }
      const timer = setTimeout(() => finish('timeout'), 2500)
      try {
        wx.loadFontFace({ family: face.family, source: 'data:font/ttf;charset=utf-8;base64,' + base64, scopes: ['native'],
          success: (result: unknown) => finish('success', result), fail: (error: unknown) => finish('fail', error) })
      } catch (error) { finish('throw', String(error)) }
    })
    check()
    log(face.label + ' 注册', result)
  }
  // Await both registrations and settling before either context is requested.
  await new Promise(resolve => setTimeout(resolve, 600))
  check()
  for (const kind of ['page', 'component'] as const) {
    const canvas = await acquire(kind)
    check()
    canvas.width = Math.round(320 * ratio)
    canvas.height = Math.round(220 * ratio)
    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    context.translate(0, 0)
    function sample(family: string) {
      context.clearRect(0, 0, 320, 220)
      context.font = `400 100px ${family}` // Same weight/size/family form as the reference library.
      context.fillStyle = '#000'
      context.textAlign = 'left'
      context.textBaseline = 'alphabetic'
      const widths = characters.map(text => Number(context.measureText(text).width.toFixed(3)))
      characters.forEach((text, index) => context.fillText(text, 20 + index * 160, 150))
      let pixels: unknown
      try {
        pixels = characters.map((_, index) => {
          const image = context.getImageData(Math.round(index * 160 * ratio), 0, Math.floor(160 * ratio), canvas.height)
          let hash = 2166136261, ink = 0
          for (let i = 3; i < image.data.length; i += 4) {
            const alpha = image.data[i]!
            hash = Math.imul(hash ^ alpha, 16777619) >>> 0
            if (alpha > 16) ink++
          }
          return { ink, hash: hash.toString(16) }
        })
      } catch (error) { pixels = String(error) }
      return { font: context.font, widths, pixels }
    }
    const fallback = sample('M3NMissingControl')
    log(kind + ' 缺字对照', fallback)
    for (const face of faces) {
      const result = sample(face.family)
      log(kind + ' ' + face.label, { ...result,
        widthPass: result.widths.every((value, index) => Math.abs(value - expected[index]!) < 0.2),
        sameFallbackPixels: typeof result.pixels !== 'string' && JSON.stringify(result.pixels) === JSON.stringify(fallback.pixels) })
    }
  }
  log('完成', '四项对照结束；success仅表示回调，widthPass与像素用于验收。子集同时改变体积、表结构和内部字族，不单独证明体积限制。')
}
