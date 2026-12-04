import { harmonicaDiagram, HARMONICA_VIEWBOX, HARMONICA_TILE } from '../src/lib/harmonica-diagram'
import { continuityColor, type HarmonicaTuning } from '../src/lib/harmonica-scales'

/** Native Canvas adapter for the same geometry as the website's SVG. */
export function drawHarmonicaDiagram(ctx: CanvasRenderingContext2D, key: number, tuning: HarmonicaTuning, width: number) {
  const scene = harmonicaDiagram(key, tuning)
  const ratio = width / HARMONICA_VIEWBOX.width
  ctx.save()
  ctx.scale(ratio, ratio)
  ctx.translate(0, -HARMONICA_VIEWBOX.y)
  const round = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke: string) => {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath()
    ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.stroke()
  }
  const text = (label: string, x: number, y: number, size: number, color: string, weight = '400') => {
    ctx.font = `${weight} ${size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color; ctx.fillText(label, x, y)
  }
  const tile = (item: typeof scene.tiles[number]) => {
    ctx.lineWidth = 1
    round(item.x, item.y, HARMONICA_TILE, HARMONICA_TILE, 4, item.inScale ? '#e4f0e7' : '#f8f9f7', item.inScale ? '#9ab8a3' : '#eef0ec')
    const color = item.inScale ? '#204e38' : '#c8cec7'
    if (item.degree.length > 1) text(item.degree.slice(0, -1), item.x + 9, item.y + 27, 14, color, item.inScale ? '700' : '400')
    text(item.degree.slice(-1), item.x + 22, item.y + 30, 23, color, item.inScale ? '700' : '400')
    for (let i = 0; i < Math.abs(item.octave); i++) {
      ctx.beginPath(); ctx.arc(item.x + 22, item.y + 22 + (item.octave > 0 ? -14 - i * 3 : 14 + i * 3), 1.25, 0, Math.PI * 2); ctx.fill()
    }
  }
  scene.tiles.filter(item => !item.inScale).forEach(tile)
  ctx.lineWidth = 1.5
  round(20, 136, 584, 46, 13, '#f7f8f5', '#7c8d87')
  ctx.beginPath(); ctx.moveTo(30, 144); ctx.lineTo(594, 144); ctx.moveTo(30, 174); ctx.lineTo(594, 174)
  ctx.moveTo(604, 153); ctx.lineTo(614, 153); ctx.lineTo(614, 165); ctx.lineTo(604, 165); ctx.moveTo(614, 149); ctx.lineTo(614, 169); ctx.stroke()
  for (const x of [25, 599]) { ctx.beginPath(); ctx.arc(x, 159, 2, 0, Math.PI * 2); ctx.fillStyle = '#f7f8f5'; ctx.fill(); ctx.stroke() }
  for (let i = 0; i < 12; i++) { round(30 + i * 48, 150, 36, 18, 3, '#e4eae5', '#7c8d87'); text(String(i + 1), 48 + i * 48, 163, 10, '#4c6258') }
  for (const [label, y] of [['按', 38], ['吹', 96], ['吸', 222], ['按', 280]] as const) { ctx.font = '400 12px sans-serif'; ctx.fillStyle = '#5b6d63'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(label, 18, y) }
  scene.tiles.filter(item => item.inScale).forEach(tile)
  ctx.lineWidth = Math.min(3, Math.max(2, width * .0025)) / ratio; ctx.lineCap = 'round'
  for (const edge of scene.edges) {
    // Older native canvases accept comma-separated HSL, not modern CSS syntax.
    ctx.strokeStyle = continuityColor(edge.score).replace(/hsl\(([^ ]+) ([^ ]+) ([^)]+)\)/, 'hsl($1, $2, $3)')
    ctx.beginPath(); ctx.moveTo(edge.start.x, edge.start.y); ctx.quadraticCurveTo(edge.control.x, edge.control.y, edge.end.x, edge.end.y); ctx.stroke()
  }
  ctx.restore()
}

export { HARMONICA_FIFTHS, difficultyColor } from '../src/lib/harmonica-diagram'
export { harmonicaScale, harmonicaLayout, HARMONICA_KEYS, actionLabel, degreeLabel } from '../src/lib/harmonica-scales'
