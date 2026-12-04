import { miniFontSources } from './font-loading.js'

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
  function widths(family: string, texts: string[], weight = '') {
    context.font = '10px sans-serif'
    const requested = `${weight ? weight + ' ' : ''}100px "${family}"`
    context.font = requested
    return { requested, selected: context.font, values: texts.map(text => Number(context.measureText(text).width.toFixed(3))) }
  }
  function sample(stage: string, family = music.family) {
    check()
    const saved = context.font
    try {
      log(stage, { music: widths(family, musicText), canonicalMusic: family === music.family ? undefined : widths(music.family, musicText),
        latin: widths(latin.family, latinText, '500'), selectedFamilyLatin: widths(family, latinText, '500'), expectedMusic: [67.1, 42.2] })
    } finally { context.font = saved }
  }
  function pixels(stage: string, family: string) {
    check()
    context.save()
    try {
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#000000'
      context.textBaseline = 'alphabetic'
      context.textAlign = 'left'
      context.font = `100px "${family}"`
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
      log(stage + ' 实绘像素[谱号,音符头,系统Aa]', regions)
    } catch (error) { log(stage + ' 实绘像素不可用', String(error)) }
    finally { context.restore() }
  }
  function source(face: Face, mime?: string) {
    return mime ? `data:${mime};base64,` + face.data.slice(face.data.indexOf(',') + 1) : face.data
  }
  async function register(label: string, face: Face, family: string, mime?: string, desc = false) {
    check()
    const data = source(face, mime)
    const options = { family, source: 'url("' + data + '")', global: true, scopes: ['native'],
      ...(desc ? { desc: { style: 'normal', weight: face.weight } } : {}) }
    log(label + ' 请求', { ...options, source: data.slice(0, data.indexOf(',')), sourceChars: options.source.length, bytesFrom: face.family })
    await new Promise<void>(resolve => {
      let done = false
      const finish = () => { if (!done) { done = true; clearTimeout(timeout); resolve() } }
      const timeout = setTimeout(() => { log(label + ' 超时', '2500ms，继续观察实际字宽'); finish() }, 2500)
      try {
        wx.loadFontFace({ ...options,
          success: (result: unknown) => { log(label + ' success', result); finish() },
          fail: (result: unknown) => { log(label + ' fail', result); finish() },
          complete: (result: unknown) => log(label + ' complete', result),
        })
      } catch (error) { log(label + ' throw', String(error)); finish() }
    })
    check()
    sample(label + ' 回调后立即', family)
    await wait(100)
    sample(label + ' 回调后100ms', family)
    await wait(500)
    sample(label + ' 回调后600ms', family)
    pixels(label, family)
  }
  sample('S0 尚未调用诊断注册')
  log('S0 系统字体对照', ['sans-serif', 'serif', 'monospace'].map(family => ({ family, music: widths(family, musicText).values, latin: widths(family, latinText).values })))
  pixels('S0', music.family)
  // Cold-start sequence contains exactly one font until S2. No application registries run here.
  await register('S1 单独Bravura/无desc/原始DataURL', music, music.family)
  const alias = 'M3NProbeMusic'
  await register('S2 相同来源/新字族(检查来源缓存)', music, alias)
  await register('S3 新来源font/ttf/新字族', music, alias + 'Ttf', 'font/ttf')
  await register('S4a Barlow先注册', latin, 'M3NLatinFirst', 'application/octet-stream', true)
  await register('S4b Bravura后注册', music, 'M3NMusicSecond', 'application/octet-stream', true)
  // Reverse order uses a different source string to avoid the prior source's deduplication.
  await register('S5a Bravura先注册', music, 'M3NMusicFirst', 'application/font-sfnt', true)
  await register('S5b Barlow后注册', latin, 'M3NLatinSecond', 'application/font-sfnt', true)
  sample('S5c 加载Barlow后再查Bravura', 'M3NMusicFirst')
  pixels('S5c', 'M3NMusicFirst')
  log('S5d Barlow别名字宽', ['M3NLatinFirst', 'M3NLatinSecond'].map(family => widths(family, latinText, '500')))
  // A fresh backing store and an independent native context separate registration from context caching.
  canvas.width = 641
  canvas.width = 640
  sample('S6 重置画布后', 'M3NMusicFirst')
  if (wx.createOffscreenCanvas) {
    try {
      const offscreen = wx.createOffscreenCanvas({ type: '2d', width: 320, height: 220 }).getContext('2d')
      offscreen.font = '100px "M3NMusicFirst"'
      log('S7 独立离屏Canvas', { font: offscreen.font, music: musicText.map(text => offscreen.measureText(text).width) })
    } catch (error) { log('S7 离屏Canvas不可用', String(error)) }
  } else log('S7 离屏Canvas接口不可用')
  pixels('S8 最终画面', 'M3NMusicFirst')
  log('完成', 'success不代表字宽或像素成功；S1前仅Bravura；S4/S5比较顺序；S6/S7比较Canvas缓存')
}
