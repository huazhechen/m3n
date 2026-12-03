import { type ScoreDocument } from '@m3n/notation'
import { NumberedNotationScore, NumberedLayoutTask, NumberedTextMeasurementCache, SCORE_LATIN_FONT, SCORE_MUSIC_FONT, SCORE_TEXT_FONT, scoreFontFamily, type NumberedNotationRenderOptions, type PreparedNumberedNotationScore } from '@m3n/numbered-notation'
import { measureNumberedWidth, prepareNumberedWidth } from '@m3n/numbered-notation/width-measurement'
import { prepareStaffLayout, prepareStaffMeasurementTask, type StaffMeasurementPlatform } from '@m3n/score-renderer/staff-layout'
import { measureStaffWidth, prepareStaffWidth } from '@m3n/score-renderer/staff-measurement'
import { displaySpacing, selectScoreLayout, type NotationMode, type RenderCancellation } from '@m3n/score-core/rendering'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { parse, type TNode } from 'txml/txml'
import svgpath from 'svgpath'
import barlow from 'm3n-font:BarlowSemiCondensed-Medium.ttf'
import bravura from 'm3n-font:Bravura.ttf'

declare const wx: { loadFontFace(options: Record<string, unknown>): void }

let fonts: Promise<void> | undefined
function prepareFonts() {
  fonts ??= Promise.all([
    [SCORE_LATIN_FONT, barlow, '500'], [SCORE_MUSIC_FONT, bravura, '400'],
  ].map(([family, data, weight]) => new Promise<void>((resolve, reject) => wx.loadFontFace({
    family, source: 'url("' + data + '")', scopes: ['native'], desc: { weight },
    success: () => resolve(), fail: () => reject(new Error('谱面字体加载失败，请重试。')),
  })))).then(() => {}).catch(error => { fonts = undefined; throw error })
  return fonts
}

function canvasFont(family: string, size: number, weight: number | string, style: string) {
  const names = scoreFontFamily(family, true).split(',').map(name => {
    const trimmed = name.trim()
    return trimmed.includes(' ') ? '"' + trimmed + '"' : trimmed
  }).join(', ')
  return style + ' ' + weight + ' ' + size + 'px ' + names
}

function canvasMeasure(context: CanvasRenderingContext2D) {
  const cache = new Map<string, TextMetrics>()
  return (text: string, family: string, size: number, weight: number, style: string) => {
    const font = canvasFont(family, size, weight, style)
    const key = font + '\n' + text
    const saved = cache.get(key)
    if (saved) return saved
    context.textAlign = 'left'
    context.textBaseline = 'alphabetic'
    context.font = font
    const measurement = context.measureText(text)
    cache.set(key, measurement)
    return measurement
  }
}

const metric = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback
const yieldToWechat = () => new Promise<void>(resolve => setTimeout(resolve, 0))

export async function layoutMiniScore(document: ScoreDocument, notation: NotationMode, context: CanvasRenderingContext2D, signal?: RenderCancellation, options: { paged?: boolean; measureNumbers?: boolean } = {}) {
  await prepareFonts()
  signal?.throwIfAborted()
  const paged = options.paged !== false
  const spacing = displaySpacing({ notationMode: notation, paged })
  const measure = canvasMeasure(context)
  const { regularWeight, textWeight, boldWeight } = scoreLayoutConfig.fonts
  if (notation === 'staff') {
    const measurementPlatform: StaffMeasurementPlatform = {
      prepareFonts,
      textMeasurer: () => (text, size, bold = false, italic = false, family = SCORE_TEXT_FONT) => {
        const m = measure(text, family, size, bold ? boldWeight : textWeight, italic ? 'italic' : 'normal')
        return { width: m.width, left: -metric(m.actualBoundingBoxLeft, 0), right: metric(m.actualBoundingBoxRight, m.width),
          ascent: metric(m.actualBoundingBoxAscent, size * .8), descent: metric(m.actualBoundingBoxDescent, size * .2) }
      },
    }
    const settings = { ...spacing, paged, measureNumbers: options.measureNumbers, interactive: false, measurementPlatform, systemCjk: true }
    const task = await prepareStaffMeasurementTask(document, settings, signal)
    if (!paged) {
      const render = await prepareStaffLayout(document, { ...settings, width: 640 }, signal, task)
      const page = parseScorePage(render(false)[0]!)
      return { pages: [page], continuous: () => page }
    }
    const selected = await selectScoreLayout<Awaited<ReturnType<typeof prepareStaffLayout>>>({
      measure: (width, candidatePolicy, onPrepared) => measureStaffWidth(document, width, settings, signal, { task, candidatePolicy, onPrepared, prepareLayout: prepareStaffLayout }),
      prepare: (width, candidatePolicy, onPrepared) => prepareStaffWidth(document, width, settings, signal, { task, candidatePolicy, onPrepared, prepareLayout: prepareStaffLayout }),
    }, yieldToWechat, signal)
    const render = selected.prepared ?? await prepareStaffLayout(document, { ...settings, width: selected.width }, signal, task)
    return { pages: render(true).map(parseScorePage), continuous: () => parseScorePage(render(false)[0]!) }
  }

  const settings: Partial<NumberedNotationRenderOptions> = {
    ...spacing, paged, measureNumbers: options.measureNumbers, systemCjk: true, layoutTask: new NumberedLayoutTask(), textMeasurementCache: new NumberedTextMeasurementCache(),
    textMeasurer: { measureText(text, style) {
      const size = style.fontSize
      const family = style.fontFamily ?? SCORE_TEXT_FONT
      const m = measure(text, family, size, style.fontWeight ?? (family === SCORE_TEXT_FONT ? textWeight : regularWeight), style.fontStyle ?? 'normal')
      const ascent = metric(m.actualBoundingBoxAscent, size * .8)
      const descent = metric(m.actualBoundingBoxDescent, size * .2)
      const left = metric(m.actualBoundingBoxLeft, 0)
      const right = metric(m.actualBoundingBoxRight, m.width)
      return { w: Math.max(m.width, size * .25), h: ascent + descent, baseline: ascent,
        advance: m.width, inkLeft: -left, inkRight: right, centerOffset: (right - left - m.width) / 2 }
    } },
  }
  if (!paged) {
    const page = parseScorePage(NumberedNotationScore.create(document).render({ ...settings, width: 640, paged: false })[0]!)
    signal?.throwIfAborted()
    return { pages: [page], continuous: () => page }
  }
  const { prepared } = await selectScoreLayout<PreparedNumberedNotationScore>({
    measure: (width, candidatePolicy, onPrepared) => measureNumberedWidth(document, width, { settings, signal, candidatePolicy, onPrepared }).candidate,
    prepare: (width, candidatePolicy, onPrepared) => prepareNumberedWidth(document, width, { settings, signal, candidatePolicy, onPrepared }),
  }, yieldToWechat, signal)
  if (!prepared) throw new Error('未能排版这首曲目。')
  return { pages: prepared.renderPaged().map(parseScorePage), continuous: () => parseScorePage(prepared.renderContinuous()[0]!) }
}

const numbers = (value: string) => (value.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
function parseScorePage(markup: string) {
  const node = parse(markup, { keepWhitespace: true, decodeEntities: true }).find((entry): entry is TNode => typeof entry !== 'string' && entry.tagName === 'svg')
  if (!node) throw new Error('谱面缺少画布尺寸。')
  const [x = 0, y = 0, width = 0, height = 0] = numbers(node.attributes.viewBox ?? '')
  if (!(width > 0 && height > 0)) throw new Error('谱面画布尺寸无效。')
  return { node, x, y, width, height }
}

type ScorePage = ReturnType<typeof parseScorePage>

export function scoreImageSize(page: ScorePage, preferredWidth: number) {
  // Bound both texture dimensions and the RGBA backing store on mobile.
  const scale = Math.min(preferredWidth / page.width, 4096 / page.width, 4096 / page.height,
    Math.sqrt(6_000_000 / (page.width * page.height)))
  return { width: Math.max(1, Math.floor(page.width * scale)), height: Math.max(1, Math.floor(page.height * scale)) }
}

type Style = Record<string, string>
const paintProperties = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
  'fill-rule', 'fill-opacity', 'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'color']

export function drawScorePage(context: CanvasRenderingContext2D, page: ScorePage, width: number, height: number) {
  context.save()
  try {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    const scale = Math.min(width / page.width, height / page.height)
    context.scale(scale, scale)
    context.translate(-page.x, -page.y)
    paint(context, page.node, { fill: '#000', stroke: 'none', color: '#000' })
  } finally { context.restore() }
}

function paint(context: CanvasRenderingContext2D, node: TNode, inherited: Style) {
  const { tagName, attributes, children } = node
  if (['defs', 'style', 'desc', 'title', 'metadata'].includes(tagName)
    || attributes.display === 'none' || attributes.visibility === 'hidden'
) return
  const style = { ...inherited }
  for (const name of paintProperties) if (attributes[name] != null) style[name] = attributes[name]
  const coord = (name: string, fallback = 0) => Number(attributes[name] ?? fallback)
  if (tagName === 'rect' && attributes.width === '100%' && attributes.height === '100%') return
  context.save()
  try {
    for (const match of (attributes.transform ?? '').matchAll(/(matrix|translate|rotate|scale)\(([^)]+)\)/g)) {
      const values = numbers(match[2]!)
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = values
      switch (match[1]) {
        case 'matrix': context.transform(a, b, c, d, e, f); break
        case 'translate': context.translate(a, b); break
        case 'scale': context.scale(a, values[1] ?? a); break
        case 'rotate':
          context.translate(b, c)
          context.rotate(a * Math.PI / 180)
          context.translate(-b, -c)
          break
      }
    }
    if (attributes.opacity !== undefined) context.globalAlpha *= coord('opacity', 1)
    if (tagName === 'svg' || tagName === 'g' || tagName === 'a') {
      for (const child of children) if (typeof child !== 'string') paint(context, child, style)
      return
    }
    const fill = style.fill === 'currentColor' ? style.color! : style.fill!
    const stroke = style.stroke === 'currentColor' ? style.color! : style.stroke!
    if (tagName === 'text') {
      if (fill === 'none') return
      const text = children.filter(child => typeof child === 'string').join('')
      context.font = canvasFont(style['font-family'] ?? SCORE_TEXT_FONT, Number(style['font-size'] ?? 16),
        style['font-weight'] ?? 500, style['font-style'] ?? 'normal')
      context.textBaseline = 'alphabetic'
      context.textAlign = style['text-anchor'] === 'middle' ? 'center' : style['text-anchor'] === 'end' ? 'right' : 'left'
      context.fillStyle = fill
      context.globalAlpha *= Number(style['fill-opacity'] ?? 1)
      context.fillText(text, coord('x') + coord('dx'), coord('y') + coord('dy'))
      return
    }
    context.beginPath()
    switch (tagName) {
      case 'path':
        svgpath(attributes.d ?? '').abs().unarc().unshort().iterate((segment, _i, x, y) => {
          switch (segment[0]) {
            case 'M': context.moveTo(segment[1], segment[2]); break
            case 'L': context.lineTo(segment[1], segment[2]); break
            case 'H': context.lineTo(segment[1], y); break
            case 'V': context.lineTo(x, segment[1]); break
            case 'C': context.bezierCurveTo(segment[1], segment[2], segment[3], segment[4], segment[5], segment[6]); break
            case 'Q': context.quadraticCurveTo(segment[1], segment[2], segment[3], segment[4]); break
            case 'Z': case 'z': context.closePath(); break
          }
        })
        break
      case 'line': context.moveTo(coord('x1'), coord('y1')); context.lineTo(coord('x2'), coord('y2')); break
      case 'rect': {
        const x = coord('x'), y = coord('y'), width = coord('width'), height = coord('height')
        const radius = Math.min(width / 2, height / 2, coord('rx', coord('ry')))
        if (radius > 0) {
          context.moveTo(x + radius, y)
          context.arcTo(x + width, y, x + width, y + height, radius)
          context.arcTo(x + width, y + height, x, y + height, radius)
          context.arcTo(x, y + height, x, y, radius)
          context.arcTo(x, y, x + width, y, radius)
          context.closePath()
        } else context.rect(x, y, width, height)
        break
      }
      case 'circle': context.arc(coord('cx'), coord('cy'), coord('r'), 0, Math.PI * 2); break
      case 'ellipse': context.ellipse(coord('cx'), coord('cy'), coord('rx'), coord('ry'), 0, 0, Math.PI * 2); break
      case 'polyline': case 'polygon': {
        const [x, y, ...rest] = numbers(attributes.points ?? '')
        if (x === undefined || y === undefined) return
        context.moveTo(x, y)
        for (let i = 0; i + 1 < rest.length; i += 2) context.lineTo(rest[i]!, rest[i + 1]!)
        if (tagName === 'polygon') context.closePath()
        break
      }
      default: throw new Error('谱面包含无法绘制的元素：' + tagName)
    }
    const alpha = context.globalAlpha
    if (fill !== 'none' && tagName !== 'line') {
      context.fillStyle = fill
      context.globalAlpha = alpha * Number(style['fill-opacity'] ?? 1)
      context.fill(style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero')
    }
    if (stroke !== 'none') {
      context.globalAlpha = alpha * Number(style['stroke-opacity'] ?? 1)
      context.strokeStyle = stroke
      context.lineWidth = Number(style['stroke-width'] ?? 1)
      context.lineCap = (style['stroke-linecap'] ?? 'butt') as CanvasLineCap
      context.lineJoin = (style['stroke-linejoin'] ?? 'miter') as CanvasLineJoin
      if (style['stroke-dasharray']) context.setLineDash(numbers(style['stroke-dasharray']))
      context.stroke()
    }
  } finally { context.restore() }
}
