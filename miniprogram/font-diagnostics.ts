import { miniFontSources } from './font-loading.js'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  getAppBaseInfo?: () => Record<string, unknown>
  getDeviceInfo?: () => Record<string, unknown>
  getWindowInfo?: () => Record<string, unknown>
  getSystemInfoSync?: () => Record<string, unknown>
}
type DiagnosticCanvas = { width: number; height: number; getContext(type: '2d'): CanvasRenderingContext2D }
type Observer = { log(line: string): void; cancelled(): boolean }
export type CanvasProvider = (kind: 'page' | 'component') => Promise<DiagnosticCanvas>

/** Direct HTTPS registration: never use request/downloadFile or local file transport. */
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
  log('方式', 'wx.loadFontFace直接引用score.cheesefans.com；未调用downloadFile/request，未更改合法域名或关闭域名校验。回调与真实字宽分别记录。')
  const faces = miniFontSources().map(face => ({ ...face,
    url: 'https://score.cheesefans.com/fonts/' + (face.family === 'Bravura' ? 'Bravura.ttf' : 'BarlowSemiCondensed-Medium.ttf') + '?v=' + face.metadata.fnv1a,
  }))
  const callbacks: Record<string, string> = {}
  for (const face of faces) {
    check()
    log('注册请求', { family: face.family, url: face.url, scopes: ['webview', 'native'], weight: face.weight, expectedBytes: face.metadata.bytes })
    callbacks[face.family] = await new Promise<string>(resolve => {
      let done = false
      const finish = (status: string, detail: unknown) => {
        if (done) return
        done = true
        clearTimeout(timer)
        log('注册回调', { family: face.family, status, detail })
        resolve(status)
      }
      const timer = setTimeout(() => finish('timeout', '10000ms'), 10000)
      try {
        wx.loadFontFace({ family: face.family, source: 'url("' + face.url + '")', scopes: ['webview', 'native'],
          desc: { style: 'normal', weight: face.weight },
          success: (result: unknown) => finish('success', result), fail: (error: unknown) => finish('fail', error) })
      } catch (error) { finish('throw', String(error)) }
    })
  }
  check()
  await new Promise(resolve => setTimeout(resolve, 600))
  check()
  for (const kind of ['page', 'component'] as const) {
    const canvas = await acquire(kind)
    check()
    canvas.width = Math.round(320 * ratio)
    canvas.height = Math.round(220 * ratio)
    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    context.fillStyle = '#000'
    context.textAlign = 'left'
    context.textBaseline = 'alphabetic'
    function widths(family: string, texts: string[], weight: string) {
      context.font = '10px sans-serif'
      context.font = `${weight} 100px "${family}"`
      return texts.map(text => Number(context.measureText(text).width.toFixed(3)))
    }
    const missingMusic = widths('M3NMissingControl', ['\ue050', '\ue0a2'], '400')
    const missingLatin = widths('M3NMissingControl', ['iiii', 'WWWW'], '500')
    const music = widths('Bravura', ['\ue050', '\ue0a2'], '400')
    const latin = widths('Barlow Semi Condensed', ['iiii', 'WWWW'], '500')
    context.clearRect(0, 0, 320, 220)
    context.font = '400 100px "Bravura"'
    context.fillText('\ue050', 20, 145)
    context.fillText('\ue0a2', 180, 145)
    context.font = '500 32px "Barlow Semi Condensed"'
    context.fillText('iiii WWWW', 20, 200)
    let pixels: unknown
    try {
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      let hash = 2166136261, ink = 0
      for (let i = 3; i < image.data.length; i += 4) {
        const alpha = image.data[i]!
        hash = Math.imul(hash ^ alpha, 16777619) >>> 0
        if (alpha > 16) ink++
      }
      pixels = { ink, hash: hash.toString(16) }
    } catch (error) { pixels = String(error) }
    log(kind + ' 结果', { missingMusic, music, expectedMusic: [67.1, 42.2], musicPass: music.every((value, i) => Math.abs(value - [67.1, 42.2][i]!) < 0.2),
      missingLatin, latin, latinChanged: latin.some((value, i) => Math.abs(value - missingLatin[i]!) > 0.2), pixels })
  }
  log('完成', { callbacks, note: '仅本诊断尝试HTTPS；谱面加载暂未改动。域名限制以真机回调为准，success不等于字形生效。' })
}
