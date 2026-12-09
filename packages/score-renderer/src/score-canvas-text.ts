import { scoreExportCheckpoint, waitForScoreExport } from './score-export-task.js'

const ns = 'http://www.w3.org/2000/svg'

/** Freeze text with the document's loaded fonts before SVG image decoding.
 * Canvas uses system fonts and FontFaces directly, including on browsers whose
 * SVG image decoder cannot reliably paint embedded web fonts. */
export async function rasterizeScoreText(svg: SVGSVGElement, pixelRatio: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none'
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host); host.append(svg)
  const canvas = document.createElement('canvas')
  try {
    await waitForScoreExport(document.fonts.ready, signal)
    const checkpoint = scoreExportCheckpoint(signal)
    const rasters = new Map<string, string>()
    const replacements: Array<{ text: SVGTextElement; image: SVGImageElement }> = []
    for (const text of svg.querySelectorAll('text')) {
      const pause = checkpoint()
      if (pause) await pause
      const value = text.textContent ?? ''
      if (!value.trim() || !text.getNumberOfChars()) continue
      const style = getComputedStyle(text), bounds = text.getBBox()
      if (style.display === 'none' || style.visibility === 'hidden' || !bounds.width || !bounds.height) continue
      const size = Number.parseFloat(style.fontSize), stroke = Number.parseFloat(style.strokeWidth) || 0
      const padding = Math.max(2, stroke * 2, size / 4)
      const x = bounds.x - padding, y = bounds.y - padding
      const width = bounds.width + padding * 2, height = bounds.height + padding * 2
      const matrix = text.getCTM()
      const scale = pixelRatio * Math.max(matrix ? Math.hypot(matrix.a, matrix.b) : 1, matrix ? Math.hypot(matrix.c, matrix.d) : 1)
      const origin = text.getStartPositionOfChar(0)
      const positioned = text.children.length > 0 || ['dx', 'dy', 'rotate', 'textLength'].some(name => text.hasAttribute(name))
        || ['x', 'y'].some(name => (text.getAttribute(name)?.trim().split(/[ ,]+/).length ?? 0) > 1)
      // Identical ordinary text can share its raster within this export. Exact
      // dimensions, subpixel origin and all Canvas paint inputs determine identity.
      const key = positioned ? undefined : JSON.stringify([
        value, width, height, scale, origin.x - x, origin.y - y,
        style.fontStyle, style.fontWeight, size, style.fontFamily, style.direction,
        style.fill, style.fillOpacity, style.stroke, style.strokeOpacity, stroke,
        style.strokeLinejoin, style.strokeLinecap,
      ])
      let url = key === undefined ? undefined : rasters.get(key)
      if (url === undefined) {
        canvas.width = Math.max(1, Math.ceil(width * scale)); canvas.height = Math.max(1, Math.ceil(height * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('无法创建文字画布。')
        context.scale(canvas.width / width, canvas.height / height)
        context.translate(-x, -y)
        context.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`
        context.direction = style.direction === 'rtl' ? 'rtl' : 'ltr'
        context.textAlign = 'start'
        context.textBaseline = 'alphabetic'
        context.lineWidth = stroke
        context.lineJoin = style.strokeLinejoin as CanvasLineJoin
        context.lineCap = style.strokeLinecap as CanvasLineCap
        const paint = (content: string, px: number, py: number, rotation = 0) => {
          context.save()
          context.translate(px, py); context.rotate(rotation * Math.PI / 180)
          if (style.fill !== 'none') {
            context.fillStyle = style.fill; context.globalAlpha = Number.parseFloat(style.fillOpacity)
            context.fillText(content, 0, 0)
          }
          if (style.stroke !== 'none' && stroke > 0) {
            context.strokeStyle = style.stroke; context.globalAlpha = Number.parseFloat(style.strokeOpacity)
            context.strokeText(content, 0, 0)
          }
          context.restore()
        }
        // Ordinary text retains browser shaping and kerning. Explicit character
        // positions/rotations are already resolved by SVG layout.
        if (positioned) {
          let offset = 0
          for (const char of value) {
            const position = text.getStartPositionOfChar(offset)
            paint(char, position.x, position.y, text.getRotationOfChar(offset))
            offset += char.length
          }
        } else paint(value, origin.x, origin.y)
        url = canvas.toDataURL('image/png')
        if (key !== undefined) rasters.set(key, url)
      }
      const image = document.createElementNS(ns, 'image')
      for (const attr of text.attributes) if (['transform', 'class', 'id'].includes(attr.name) || attr.name.startsWith('data-')) image.setAttribute(attr.name, attr.value)
      image.setAttribute('opacity', style.opacity)
      for (const [name, value] of Object.entries({ x, y, width, height })) image.setAttribute(name, String(value))
      image.setAttribute('preserveAspectRatio', 'none')
      image.setAttribute('href', url)
      image.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url)
      replacements.push({ text, image })
    }
    signal?.throwIfAborted()
    for (const { text, image } of replacements) text.replaceWith(image)
  } finally {
    svg.remove(); host.remove()
    canvas.width = 0; canvas.height = 0
  }
}
