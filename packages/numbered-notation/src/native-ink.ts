import { scoreLayoutConfig } from './score-layout-config.js'
import { nativeStyle } from './native-style.js'
import { SCORE_TEXT_FONT, SCORE_TEXT_WEIGHT } from './font-family.js'
import { parse, type TNode } from 'txml/txml'
import type { TextMeasurer } from './native-measure.js'
import { transformNativeInk, type NativeMatrix } from './native-transform.js'

/** Painted bounds, in baseline coordinates. Font size is never an ink height. */
import type { ScoreInk as NativeInk } from './layout/geometry.js'
export type { ScoreInk as NativeInk } from './layout/geometry.js'
export function unionNativeInk(boxes: NativeInk[]): NativeInk {
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  for(const box of boxes){left=Math.min(left,box.left);right=Math.max(right,box.right);top=Math.min(top,box.top);bottom=Math.max(bottom,box.bottom)}
  return {left,right,top,bottom}
}
export function translateNativeInk(b: NativeInk, x: number, y: number): NativeInk {
  return { left: b.left + x, right: b.right + x, top: b.top + y, bottom: b.bottom + y }
}

const pathBounds = new Map<string, NativeInk>()
/** Exact polynomial extrema; repeated music outlines share bounded cached ink. */
export function nativePathInk(d: string): NativeInk {
  const cached = pathBounds.get(d)
  if (cached) return { ...cached }
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? []
  const points: { x: number; y: number }[] = []
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, command = ''
  const add = (a: number, b: number) => points.push({ x: a, y: b })
  const value = () => {
    const token = tokens[i++]
    if (token === undefined || !Number.isFinite(Number(token))) throw new Error(`Invalid native path: ${d}`)
    return Number(token)
  }
  const bezier = (p: number[], t: number): number => p.length === 1 ? p[0]! : bezier(p.slice(0, -1).map((v, j) => v * (1 - t) + p[j + 1]! * t), t)
  const roots = (p: number[]) => {
    if (p.length === 3) { const a = p[0]! - 2 * p[1]! + p[2]!; return a ? [(p[0]! - p[1]!) / a] : [] }
    const a = -p[0]! + 3 * p[1]! - 3 * p[2]! + p[3]!, b = 2 * (p[0]! - 2 * p[1]! + p[2]!), c = p[1]! - p[0]!
    if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b]
    const disc = b * b - 4 * a * c
    return disc < 0 ? [] : [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)]
  }
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i]!)) command = tokens[i++]!
    const op = command.toUpperCase(), relative = command !== op, ox = relative ? x : 0, oy = relative ? y : 0
    if (op === 'Z') { x = sx; y = sy; add(x, y); command = ''; continue }
    if (op === 'M' || op === 'L') {
      x = value() + ox; y = value() + oy; add(x, y)
      if (op === 'M') { sx = x; sy = y; command = relative ? 'l' : 'L' }
    } else if (op === 'H') { x = value() + ox; add(x, y) }
    else if (op === 'V') { y = value() + oy; add(x, y) }
    else if (op === 'Q' || op === 'C') {
      const px = [x], py = [y]
      for (let j = 0; j < (op === 'Q' ? 2 : 3); j++) { px.push(value() + ox); py.push(value() + oy) }
      for (const t of [0, 1, ...roots(px), ...roots(py)].filter(t => t >= 0 && t <= 1)) add(bezier(px, t), bezier(py, t))
      x = px.at(-1)!; y = py.at(-1)!
    } else throw new Error(`Unsupported native path command: ${command}`)
  }
  if (!points.length) throw new Error('Empty native path')
  const result = { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)), top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)) }
  if (pathBounds.size >= 4096) pathBounds.clear()
  pathBounds.set(d, result)
  return { ...result }
}

const decode = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) =>
  entity.startsWith('#') ? String.fromCodePoint(entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)))
    : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity] ?? entity))

// Parsing depends only on the literal fragment, not fonts or layout settings.
// Keep this bounded by both entries and source size; measured ink remains
// fresh and private to each caller (including after font changes).
const fragments = new Map<string, ReturnType<typeof parse>>()
let fragmentCharacters = 0
function fragmentNodes(svg: string) {
  const saved = fragments.get(svg)
  if (saved) return saved
  const nodes = parse(svg)
  if (svg.length <= 4096) {
    if (fragments.size >= 1024 || fragmentCharacters + svg.length > 262144) { fragments.clear(); fragmentCharacters = 0 }
    fragments.set(svg, nodes); fragmentCharacters += svg.length
  }
  return nodes
}

/** Measure exactly the primitive fragment that the SVG painter emits. Unsupported
 * primitives fail visibly rather than silently reserving a nominal font height.
 * Stroke expansion is conservative at corners (native paths use round joins).
 */
function nativeTextBounds(node: TNode, measurer: TextMeasurer) {
  const a = node.attributes
  const text = decode(node.children.filter(child => typeof child === 'string').join(''))
  const family = a['font-family'] ?? SCORE_TEXT_FONT
  const metrics = measurer.measureText(text, {
    fontSize: Number(a['font-size'] ?? nativeStyle.text), fontFamily: family,
    fontWeight: Number(a['font-weight'] ?? (family === SCORE_TEXT_FONT ? SCORE_TEXT_WEIGHT : scoreLayoutConfig.fonts.regularWeight)),
    fontStyle: a['font-style'] === 'italic' ? 'italic' : 'normal',
  })
  const advance = metrics.advance ?? metrics.w
  const anchor = a['text-anchor'] === 'middle' ? advance / 2 : a['text-anchor'] === 'end' ? advance : 0
  const x = Number(a.x ?? 0) - anchor
  return { left: x + (metrics.inkLeft ?? 0), right: x + (metrics.inkRight ?? metrics.w),
    baseline: metrics.baseline, height: metrics.inkBottom ?? metrics.h }
}

/** For a single plain text primitive whose baseline varies across probes. */
export function prepareNativeSvgTextInk(svg: string, measurer: TextMeasurer) {
  const node = fragmentNodes(svg)[0]
  if (!node || typeof node === 'string' || node.tagName !== 'text' || node.attributes.transform || node.attributes.stroke)
    throw new Error('Expected an untransformed text primitive without a stroke')
  return nativeTextBounds(node, measurer)
}

export function nativeSvgPieces(svg: string, measurer: TextMeasurer): NativeInk[] {
  const visit = (node: TNode | string): NativeInk[] => {
    if (typeof node === 'string') return []
    const a = node.attributes, num = (key: string, fallback = 0) => Number(a[key] ?? fallback)
    let b: NativeInk | undefined, children: NativeInk[] = []
    if (node.tagName === 'g') {
      children = node.children.flatMap(visit)
    } else if (node.tagName === 'text') {
      const { left, right, baseline, height } = nativeTextBounds(node, measurer)
      const top = num('y') - baseline
      b = { left, right, top, bottom: top + height }
    } else if (node.tagName === 'path') b = nativePathInk(a.d!)
    else if (node.tagName === 'rect') b = { left: num('x'), right: num('x') + num('width'), top: num('y'), bottom: num('y') + num('height') }
    else if (node.tagName === 'circle' || node.tagName === 'ellipse') {
      const rx = num(node.tagName === 'circle' ? 'r' : 'rx'), ry = num(node.tagName === 'circle' ? 'r' : 'ry')
      b = { left: num('cx') - rx, right: num('cx') + rx, top: num('cy') - ry, bottom: num('cy') + ry }
    } else if (node.tagName === 'line') b = { left: Math.min(num('x1'), num('x2')), right: Math.max(num('x1'), num('x2')), top: Math.min(num('y1'), num('y2')), bottom: Math.max(num('y1'), num('y2')) }
    else throw new Error(`Unsupported native primitive: ${node.tagName}`)
    return (b ? [b] : children).map(b => {
      if (a.stroke && a.stroke !== 'none') {
        const half = num('stroke-width', 1) / 2
        b = { left: b.left - half, right: b.right + half, top: b.top - half, bottom: b.bottom + half }
      }
      if (a.transform) {
        const match = /^translate\(\s*([-+.\deE]+)[ ,]+([-+.\deE]+)\s*\)$/.exec(a.transform)
        if (match) b = translateNativeInk(b, Number(match[1]), Number(match[2]))
        else {
          const matrix = /^matrix\(([^)]+)\)$/.exec(a.transform)?.[1]?.trim().split(/[ ,]+/).map(Number)
          if (!matrix || matrix.length !== 6 || !matrix.every(Number.isFinite)) throw new Error(`Unsupported native transform: ${a.transform}`)
          b = transformNativeInk(b, matrix as unknown as NativeMatrix)
        }
      }
      return b
    })
  }
  return fragmentNodes(svg).flatMap(visit)
}

export function nativeSvgInk(svg: string, measurer: TextMeasurer): NativeInk {
  const boxes = nativeSvgPieces(svg, measurer)
  if (!boxes.length) return { left: 0, right: 0, top: 0, bottom: 0 }
  return unionNativeInk(boxes)
}
