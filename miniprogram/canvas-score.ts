import type { TimedScoreElement } from '@m3n/score-core/playback'
import { type ScoreDocument } from '@m3n/notation'
import { NumberedNotationScore, NumberedLayoutTask, NumberedTextMeasurementCache, SCORE_TEXT_FONT, scoreFontFamily, type NumberedNotationRenderOptions, type PreparedNumberedNotationScore } from '@m3n/numbered-notation'
import { measureNumberedWidth, prepareNumberedWidth } from '@m3n/numbered-notation/width-measurement'
import { prepareStaffLayout, prepareStaffMeasurementTask, type StaffMeasurementPlatform } from '@m3n/score-renderer/staff-layout'
import { measureStaffWidth, prepareStaffWidth } from '@m3n/score-renderer/staff-measurement'
import { displaySpacing, selectScoreLayout, type NotationMode, type RenderCancellation } from '@m3n/score-core/rendering'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { parse, type TNode } from 'txml/txml'
import svgpath from 'svgpath'
import { prepareMiniFonts } from './font-loading.js'
import { miniCanvasFont } from './canvas-font.js'

function canvasFont(family: string, size: number, weight: number | string, style: string) {
  return miniCanvasFont(scoreFontFamily(family, true), size, weight, style)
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
  await prepareMiniFonts(context)
  signal?.throwIfAborted()
  const paged = options.paged !== false
  const spacing = displaySpacing({ notationMode: notation, paged })
  const measure = canvasMeasure(context)
  const { regularWeight, textWeight, boldWeight } = scoreLayoutConfig.fonts
  if (notation === 'staff') {
    const measurementPlatform: StaffMeasurementPlatform = {
      prepareFonts: () => prepareMiniFonts(context),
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

export function drawScorePage(context: CanvasRenderingContext2D, page: ScorePage, width: number, height: number, activeIds?: readonly TimedScoreElement[]) {
  context.save()
  try {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    const scale = Math.min(width / page.width, height / page.height)
    context.scale(scale, scale)
    context.translate(-page.x, -page.y)
    paint(context, page.node, { fill: '#000', stroke: 'none', color: '#000' }, activeIds)
  } finally { context.restore() }
}

function paint(context: CanvasRenderingContext2D, node: TNode, inherited: Style, activeIds?: readonly TimedScoreElement[]) {
  const { tagName, attributes, children } = node
  if (['defs', 'style', 'desc', 'title', 'metadata'].includes(tagName)
    || attributes.display === 'none' || attributes.visibility === 'hidden'
) return
  const sourceId = attributes['data-m3n-id'] ?? attributes.id
  const active = sourceId?.startsWith('m3n-e-') ? activeIds?.some(element => matchesElement(attributes, element)) : inherited['active'] === '1'
  const style: Style = { ...inherited, active: active ? '1' : '0' }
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
      for (const child of children) if (typeof child !== 'string') paint(context, child, style, activeIds)
      return
    }
    if (active) {
      if (style.fill !== 'none') style.fill = '#1683ff'
      if (style.stroke !== 'none') style.stroke = '#1683ff'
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

export function scorePageHasElements(page: ScorePage, elements: readonly TimedScoreElement[]) {
  const visit = (node: TNode): boolean => elements.some(element => matchesElement(node.attributes, element))
    || node.children.some(child => typeof child !== 'string' && visit(child))
  return elements.length > 0 && visit(page.node)
}

function matchesElement(attributes: Record<string, string | null>, element: TimedScoreElement) {
  const id = attributes['data-m3n-id'] ?? attributes.id ?? ''
  if (id !== element.xmlId && id !== `${element.xmlId}-rend${element.rendition}`) return false
  const slot = attributes['data-m3n-tuplet-slot']
  if (slot !== undefined && Number(slot) !== element.tupletSlot) return false
  const passes = attributes['data-m3n-passes']
  if (passes && !passes.split('-').includes(String(element.rendition))) return false
  const rendition = attributes['data-m3n-rendition']
  return passes !== undefined || rendition === undefined || Number(rendition) === element.rendition
}

type Matrix = [number, number, number, number, number, number]
const multiply = (a: Matrix, b: Matrix): Matrix => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]]
/** Text origins from the rendered score, in its viewBox coordinates. Layout is unchanged. */
export function scoreElementAnchors(page: ScorePage, elements?: readonly TimedScoreElement[]) {
  const cached = anchorCache.get(page)
  if (cached) return elements ? cached.filter(point => elements.some(element => matchesElement(point.attributes, element))) : cached
  const result: Array<{ id: string; x: number; y: number; attributes: Record<string, string | null> }> = []
  const visit = (node: TNode, parent: Matrix, owner?: { id: string; found: boolean; attributes: Record<string, string | null> }) => {
    const attrs = node.attributes
    if (['defs', 'style', 'title', 'desc'].includes(node.tagName) || /lyric|control|measure-number/.test(attrs['data-m3n-role'] ?? '') || /verse|syl/.test(attrs.class ?? '')) return
    let matrix = parent
    for (const match of (attrs.transform ?? '').matchAll(/(matrix|translate|rotate|scale)\(([^)]+)\)/g)) {
      const v = numbers(match[2]!), [a=0,b=0,c=0,d=0,e=0,f=0] = v
      if (match[1] === 'matrix') matrix = multiply(matrix, [a,b,c,d,e,f])
      if (match[1] === 'translate') matrix = multiply(matrix, [1,0,0,1,a,b])
      if (match[1] === 'scale') matrix = multiply(matrix, [a,0,0,v[1] ?? a,0,0])
      if (match[1] === 'rotate') {
        const cos = Math.cos(a*Math.PI/180), sin = Math.sin(a*Math.PI/180)
        matrix = multiply(multiply(multiply(matrix, [1,0,0,1,b,c]), [cos,sin,-sin,cos,0,0]), [1,0,0,1,-b,-c])
      }
    }
    const id = attrs['data-m3n-id'] ?? attrs.id
    if (id?.startsWith('m3n-e-')) owner = { id, found: false, attributes: attrs }
    if (node.tagName === 'text' && owner && !owner.found) {
      const x = Number(attrs.x ?? 0) + Number(attrs.dx ?? 0), y = Number(attrs.y ?? 0) + Number(attrs.dy ?? 0)
      result.push({ id: owner.id, attributes: owner.attributes, x: matrix[0]*x+matrix[2]*y+matrix[4], y: matrix[1]*x+matrix[3]*y+matrix[5] })
      owner.found = true
    }
    for (const child of node.children) if (typeof child !== 'string') visit(child, matrix, owner)
  }
  visit(page.node, [1,0,0,1,0,0])
  anchorCache.set(page, result)
  return elements ? result.filter(point => elements.some(element => matchesElement(point.attributes, element))) : result
}
const anchorCache = new WeakMap<ScorePage, Array<{ id: string; x: number; y: number; attributes: Record<string, string | null> }>>()
