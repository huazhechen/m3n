import { miniFontSources } from './font-loading.js'
import { miniCanvasFont } from './canvas-font.js'

declare const wx: {
  loadFontFace(options: Record<string, unknown>): void
  base64ToArrayBuffer?: (data: string) => ArrayBuffer
  getAppBaseInfo?: () => Record<string, unknown>
  getDeviceInfo?: () => Record<string, unknown>
  getWindowInfo?: () => Record<string, unknown>
  getSystemInfoSync?: () => Record<string, unknown>
  createOffscreenCanvas?: (options: { type: string; width: number; height: number }) => DiagnosticCanvas
}

type DiagnosticCanvas = { width: number; height: number; getContext(type: '2d'): CanvasRenderingContext2D }
type Observer = { log(line: string): void; cancelled(): boolean }
type Face = ReturnType<typeof miniFontSources>[number]
type Registration = { raw: boolean; global?: boolean; scopes?: string[]; mime?: string; invalid?: boolean; descriptors?: boolean }
const musicText = ['\ue050', '\ue0a2']
const latinText = ['iiii', 'WWWW']

/** Standalone, sequential experiments. Never import parsing or engraving modules here. */
export async function runFontDiagnostics(canvas: DiagnosticCanvas, observer: Observer) {
  const started = Date.now()
  const log = (event: string, detail: unknown = '') => {
    if (!observer.cancelled()) observer.log(`+${Date.now() - started}ms ${event}${detail === '' ? '' : ' ' + JSON.stringify(detail)}`)
  }
  const check = () => { if (observer.cancelled()) throw new Error('诊断已取消') }
  const wait = async (ms: number) => { await new Promise(resolve => setTimeout(resolve, ms)); check() }
  const safeInfo = (read: (() => unknown) | undefined) => {
    try { return read?.() ?? '接口不可用' } catch (error) { return String(error) }
  }
  const selectFields = (value: unknown, keys: string[]) => {
    const result: Record<string, unknown> = {}
    for (const key of keys) result[key] = (value as Record<string, unknown>)?.[key]
    return result
  }
  log('微信与基础库', selectFields(safeInfo(wx.getAppBaseInfo ?? wx.getSystemInfoSync), ['version', 'SDKVersion', 'host', 'language']))
  // Select non-identifying fields. Never log device IDs, credentials or font base64.
  const device = safeInfo(wx.getDeviceInfo ?? wx.getSystemInfoSync) as Record<string, unknown>
  log('设备', selectFields(device, ['platform', 'system', 'model', 'brand', 'abi']))
  const windowInfo = safeInfo(wx.getWindowInfo ?? wx.getSystemInfoSync) as Record<string, unknown>
  log('窗口', selectFields(windowInfo, ['pixelRatio', 'windowWidth', 'windowHeight']))
  const faces = miniFontSources()
  const music = faces.find(face => face.family === 'Bravura')!
  const latin = faces.find(face => face.family === 'Barlow Semi Condensed')!
  for (const face of faces) {
    const base64 = face.data.slice(face.data.indexOf(',') + 1)
    let decoded: unknown = 'base64ToArrayBuffer 不可用'
    if (wx.base64ToArrayBuffer) {
      try {
        const bytes = new Uint8Array(wx.base64ToArrayBuffer(base64))
        let hash = 2166136261
        for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0
        decoded = { bytes: bytes.length, fnv1a: hash.toString(16), matchesBuild: bytes.length === face.metadata.bytes && hash.toString(16) === face.metadata.fnv1a,
          signature: Array.from(bytes.slice(0, 4)), tables: (bytes[4]! << 8) + bytes[5]! }
      } catch (error) { decoded = String(error) }
    }
    log('包内字体', { family: face.family, header: face.data.slice(0, face.data.indexOf(',')), base64Chars: base64.length, build: face.metadata, decoded })
  }
  canvas.width = 640
  canvas.height = 220
  const context = canvas.getContext('2d')
  log('Canvas', { width: canvas.width, height: canvas.height, context: context?.constructor?.name,
    measureText: typeof context?.measureText, fillText: typeof context?.fillText, getImageData: typeof context?.getImageData })
  function widths(family: string, texts: string[], weight = '', quoted = true) {
    context.font = '10px sans-serif'
    const requested = `${weight ? weight + ' ' : ''}100px ${quoted ? '"' + family + '"' : family}`
    context.font = requested
    return { requested, selected: context.font, values: texts.map(text => Number(context.measureText(text).width.toFixed(3))) }
  }
  function sample(stage: string, family = music.family) {
    check()
    const saved = context.font
    try {
      const measured = widths(family, musicText)
      const unquoted = widths(family, musicText, '', false)
      const explicitWeight = widths(family, musicText, '400')
      log(stage, { music: measured, unquotedMusic: unquoted, explicitWeightMusic: explicitWeight,
        latin: widths(latin.family, latinText, '500'), expectedMusic: [67.1, 42.2] })
      return { quoted: measured.values, unquoted: unquoted.values, explicitWeight: explicitWeight.values }
    } finally { context.font = saved }
  }
  function pixels(stage: string, family: string, font = miniCanvasFont(family, 100)) {
    check()
    context.save()
    try {
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#000000'
      context.textBaseline = 'alphabetic'
      context.textAlign = 'left'
      context.font = font
      for (let i = 0; i < musicText.length; i++) context.fillText(musicText[i]!, 30 + i * 180, 150)
      context.font = '32px sans-serif'
      context.fillText('Aa', 400, 150)
      const regions = [0, 180, 360].map(left => {
        const image = context.getImageData(left, 0, 180, 220)
        let ink = 0, hash = 2166136261, minX = 180, minY = 220, maxX = -1, maxY = -1
        for (let p = 0; p < image.data.length; p += 4) {
          const alpha = image.data[p + 3]!
          hash = Math.imul(hash ^ alpha, 16777619) >>> 0
          if (alpha > 16) {
            const x = p / 4 % 180, y = Math.floor(p / 4 / 180)
            ink++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
          }
        }
        return { ink, box: ink ? [minX, minY, maxX, maxY] : [], alphaHash: hash.toString(16) }
      })
      log(stage + ' 实绘像素[谱号,音符头,系统Aa]', { font, regions })
    } catch (error) { log(stage + ' 实绘像素不可用', String(error)) }
    finally { context.restore() }
  }
  function source(face: Face, mime?: string) {
    return mime ? `data:${mime};base64,` + face.data.slice(face.data.indexOf(',') + 1) : face.data
  }
  const results: { stage: string; callback: string; quoted: number[]; unquoted: number[]; explicitWeight: number[]; verified: boolean }[] = []
  async function register(label: string, face: Face, family: string, settings: Registration) {
    check()
    const data = settings.invalid ? 'data:font/ttf;base64,AAEAAA==' : source(face, settings.mime)
    const options = { family, source: settings.raw ? data : 'url("' + data + '")',
      ...(settings.global === undefined ? {} : { global: settings.global }),
      ...(settings.scopes === undefined ? {} : { scopes: settings.scopes }),
      ...(settings.descriptors ? { desc: { style: 'normal', weight: face.weight } } : {}) }
    log(label + ' 请求', { ...options, source: data.slice(0, data.indexOf(',')), sourceSyntax: settings.raw ? '原始DataURL' : 'url("DataURL")',
      sourceChars: options.source.length, bytesFrom: settings.invalid ? '故意截断为4字节的无效TTF' : face.family })
    const callback = await new Promise<string>(resolve => {
      let done = false
      const finish = (status: string) => { if (!done) { done = true; clearTimeout(timeout); resolve(status) } }
      const timeout = setTimeout(() => { log(label + ' 超时', '2500ms，继续观察实际字宽'); finish('timeout') }, 2500)
      try {
        wx.loadFontFace({ ...options,
          success: (result: unknown) => { log(label + ' success', result); finish('success') },
          fail: (result: unknown) => { log(label + ' fail', result); finish('fail') },
          complete: (result: unknown) => log(label + ' complete', result),
        })
      } catch (error) { log(label + ' throw', String(error)); finish('throw') }
    })
    check()
    sample(label + ' 回调后立即', family)
    await wait(100)
    sample(label + ' 回调后100ms', family)
    await wait(500)
    const measured = sample(label + ' 回调后600ms', family)
    const matches = (values: number[]) => values.every((value, index) => Math.abs(value - [67.1, 42.2][index]!) < 1)
    results.push({ stage: label, callback, ...measured, verified: !settings.invalid && face === music && [measured.quoted, measured.unquoted, measured.explicitWeight].some(matches) })
    pixels(label, family)
  }
  function syntaxMatrix(stage: string) {
    const saved = context.font
    try {
      log(stage, [miniCanvasFont(music.family, 100), '400 100px Bravura', 'normal 400 100px "Bravura"', 'normal 400 100px Bravura',
        '100px "Bravura"', '100px Bravura'].map(requested => {
        context.font = '10px sans-serif'
        context.font = requested
        return { requested, selected: context.font, widths: musicText.map(text => Number(context.measureText(text).width.toFixed(3))) }
      }))
    } finally { context.font = saved }
  }
  sample('S0 尚未调用诊断注册')
  syntaxMatrix('F0 注册前字体声明对照')
  log('S0 系统字体对照', ['sans-serif', 'serif', 'monospace'].map(family => ({ family, music: widths(family, musicText).values, latin: widths(family, latinText).values })))
  pixels('S0', music.family)
  log('实验说明', 'T1先尝试原始DataURL和页面局部注册；T2仅改变url包装；全程复用相同字族与字节，避免别名缓存混淆。首次字宽通过后，后续可能复用已生效字体，不能据此判断各配置均有效。')
  await register('T1 单独Bravura/原始DataURL/页面局部/native', music, music.family, { raw: true, global: false, scopes: ['native'] })
  await register('T2 同字节/url包装/页面局部/native', music, music.family, { raw: false, global: false, scopes: ['native'] })
  await register('T3 原始DataURL/页面局部/默认scopes', music, music.family, { raw: true, global: false })
  await register('T4 原始DataURL/global=true/native(页面调用对照)', music, music.family, { raw: true, global: true, scopes: ['native'] })
  await register('T5 原始DataURL/页面局部/webview+native', music, music.family, { raw: true, global: false, scopes: ['webview', 'native'] })
  await register('T6 font/ttf原始DataURL/页面局部/native', music, music.family, { raw: true, global: false, scopes: ['native'], mime: 'font/ttf' })
  await register('T7 Barlow原始DataURL/页面局部/native', latin, latin.family, { raw: true, global: false, scopes: ['native'], descriptors: true })
  syntaxMatrix('F1 注册后字体声明对照')
  pixels('F2 省略字重', music.family, '100px "Bravura"')
  pixels('F3 显式400不带引号', music.family, '400 100px Bravura')
  pixels('F4 显式normal400', music.family, 'normal 400 100px "Bravura"')
  await register('C1 无效TTF/native负对照', music, 'M3NInvalidControl', { raw: true, global: false, scopes: ['native'], invalid: true })
  await register('C2 无效TTF/webview负对照', music, 'M3NInvalidControl', { raw: true, global: false, scopes: ['webview'], invalid: true })
  // A fresh backing store and an independent native context separate registration from context caching.
  canvas.width = 641
  canvas.width = 640
  sample('T8 重置画布后')
  if (wx.createOffscreenCanvas) {
    try {
      const offscreen = wx.createOffscreenCanvas({ type: '2d', width: 320, height: 220 }).getContext('2d')
      offscreen.font = miniCanvasFont(music.family, 100)
      log('T9 独立离屏Canvas', { font: offscreen.font, music: musicText.map(text => offscreen.measureText(text).width) })
    } catch (error) { log('T9 离屏Canvas不可用', String(error)) }
  } else log('T9 离屏Canvas接口不可用')
  pixels('T10 最终画面', music.family)
  log('结果汇总', results)
  log('首次字宽通过', results.find(result => result.verified)?.stage ?? '全部未通过')
  log('完成', 'C1/C2故意传无效TTF，用于对照回调可信度；它们返回失败属于正常结果，不影响乐谱。global=true页面调用仅作对照，不能替代App注册验证。')
}
