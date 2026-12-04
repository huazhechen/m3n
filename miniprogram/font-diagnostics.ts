import tinyData, { metadata } from 'm3n-probe:M3NProbeTiny.ttf'

declare const wx: {
  loadFont?: (path: string) => unknown
  canIUse?: (feature: string) => boolean
  env?: { USER_DATA_PATH?: string }
  getFileSystemManager?: () => {
    writeFileSync(path: string, data: string, encoding: 'base64'): void
    readFileSync(path: string): ArrayBuffer
  }
  getAppBaseInfo?: () => Record<string, unknown>
  getDeviceInfo?: () => Record<string, unknown>
  getWindowInfo?: () => Record<string, unknown>
  getSystemInfoSync?: () => Record<string, unknown>
}
type DiagnosticCanvas = {
  width: number; height: number
  getContext(type: '2d'): CanvasRenderingContext2D
  loadFont?: (path: string) => unknown
}
type Observer = { log(line: string): void; cancelled(): boolean }
export type CanvasProvider = (kind: 'page' | 'component') => Promise<DiagnosticCanvas>
const characters = ['\ue050', '\ue0a2']
const expected = [67.1, 42.2]

/** Probe local-file APIs independently of wx.loadFontFace; never assume they exist. */
export async function runFontDiagnostics(acquire: CanvasProvider, observer: Observer) {
  const start = Date.now()
  const check = () => { if (observer.cancelled()) throw new Error('诊断已取消') }
  const log = (label: string, data: unknown) => {
    if (!observer.cancelled()) observer.log(`+${Date.now() - start}ms ${label} ${JSON.stringify(data)}`)
  }
  const info = (read: (() => Record<string, unknown>) | undefined) => {
    try { return read?.() ?? {} } catch { return {} }
  }
  const capability = (feature: string) => {
    try { return wx.canIUse?.(feature) ?? '接口不可用' } catch { return '查询失败' }
  }
  const app = info(wx.getAppBaseInfo ?? wx.getSystemInfoSync)
  const device = info(wx.getDeviceInfo ?? wx.getSystemInfoSync)
  const ratio = Number(info(wx.getWindowInfo ?? wx.getSystemInfoSync).pixelRatio) || 1
  log('环境', { wechat: app.version, sdk: app.SDKVersion, platform: device.platform, system: device.system, model: device.model, dpr: ratio })
  log('全局能力', { 'wx.loadFont': typeof wx.loadFont, canIUseLoadFont: capability('loadFont'), canIUseCanvasLoadFont: capability('Canvas.loadFont') })
  const targets = []
  for (const kind of ['page', 'component'] as const) {
    check()
    const canvas = await acquire(kind)
    check()
    // The article requires all backing-store changes before direct registration.
    canvas.width = Math.round(320 * ratio)
    canvas.height = Math.round(220 * ratio)
    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    targets.push({ kind, canvas, context })
    log(kind + ' 能力', { 'canvas.loadFont': typeof canvas.loadFont, 'context.loadFont': typeof (context as unknown as Record<string, unknown>).loadFont })
  }
  if (typeof wx.loadFont !== 'function' && targets.every(target => typeof target.canvas.loadFont !== 'function')) {
    log('完成', '此设备未暴露 canvas.loadFont 或 wx.loadFont；文章的直接本地字体入口不可用。未写文件，未重复调用 loadFontFace。')
    return
  }
  check()
  const root = wx.env?.USER_DATA_PATH
  if (!root || !wx.getFileSystemManager) { log('完成', '缺少用户文件目录或文件接口，无法验证直接本地字体入口。'); return }
  const fs = wx.getFileSystemManager()
  const path = root + '/m3n-direct-font-' + metadata.fnv1a + '.ttf'
  fs.writeFileSync(path, tinyData.slice(tinyData.indexOf(',') + 1), 'base64')
  const bytes = new Uint8Array(fs.readFileSync(path))
  let hash = 2166136261
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
  const bytesMatch = bytes.length === metadata.bytes && hash.toString(16) === metadata.fnv1a
  log('本地子集文件', { bytes: bytes.length, fnv1a: hash.toString(16), bytesMatch, expected })
  if (!bytesMatch) { log('完成', '文件读回校验失败，停止注册。'); return }

  function sample(context: CanvasRenderingContext2D, canvas: DiagnosticCanvas, family: string) {
    context.clearRect(0, 0, 320, 220)
    context.font = '400 100px ' + JSON.stringify(family)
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
    return { font: context.font, widths, pixels, widthPass: widths.every((value, index) => Math.abs(value - expected[index]!) < 0.2) }
  }
  for (const { kind, context, canvas } of targets) log(kind + ' 注册前子集', sample(context, canvas, 'M3NProbeTiny'))
  const candidates = targets.filter(target => typeof target.canvas.loadFont === 'function').map(target => ({
    label: target.kind + '.canvas.loadFont', invoke: () => target.canvas.loadFont!(path), targets: [target],
  }))
  if (typeof wx.loadFont === 'function') candidates.push({ label: 'wx.loadFont', invoke: () => wx.loadFont!(path), targets })
  for (const candidate of candidates) {
    check()
    let returned: unknown
    try {
      returned = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('本地字体接口2500ms超时')), 2500)
        try { Promise.resolve(candidate.invoke()).then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) }) }
        catch (error) { clearTimeout(timer); reject(error) }
      })
    } catch (error) { log(candidate.label, { error: String(error) }); continue }
    check()
    log(candidate.label + ' 返回', { type: typeof returned, family: typeof returned === 'string' ? returned : null })
    if (typeof returned !== 'string' || !returned.trim()) continue
    const family = returned.trim()
    let passed = false
    for (const delay of [120, 480]) {
      await new Promise(resolve => setTimeout(resolve, delay))
      check()
      for (const { kind, canvas, context } of candidate.targets) {
        const measured = sample(context, canvas, family)
        log(candidate.label + ' ' + kind + ' ' + (delay === 120 ? '120ms' : '600ms'), measured)
        passed ||= measured.widthPass
      }
      if (passed) break
    }
    // Once a candidate takes effect, later calls could reuse its cache.
    if (passed) { log('完成', '直接本地字体取得预期字宽；停止后续候选以免缓存混淆。仍需结合像素及冷启动确认，尚未接入乐谱。'); return }
  }
  log('完成', '已暴露的直接本地接口均未取得预期字宽；未重复调用 loadFontFace，未联网。')
}
