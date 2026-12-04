import { point } from '../src/lib/circle-of-fifths-geometry'
import { CIRCLE_OF_FIFTHS, circleKeyTarget, currentKeyIndex, isMinorKey, keyPitchClass, TRANSPOSE_KEYS } from '../src/lib/transpose-key'
export { CIRCLE_OF_FIFTHS, circleKeyTarget, nearestKeyTranspose } from '../src/lib/transpose-key'
export function transposeLabel(key: string, transpose: number) {
  const current = currentKeyIndex(key, transpose)
  return isMinorKey(key) ? CIRCLE_OF_FIFTHS.find(([, minor]) => keyPitchClass(minor) === current)![1] : TRANSPOSE_KEYS[current]
}
export function drawFifths(ctx: CanvasRenderingContext2D, key: string, transpose: number, width: number) {
  const minor = isMinorKey(key), current = currentKeyIndex(key, transpose)
  ctx.save(); ctx.scale(width / 360, width / 360)
  const wedge = (inner: number, outer: number, index: number) => {
    const [x, y] = point(outer, index * 30 - 15)
    const start = (index * 30 - 105) * Math.PI / 180, end = (index * 30 - 75) * Math.PI / 180
    ctx.beginPath(); ctx.moveTo(x!, y!); ctx.arc(180, 180, outer, start, end)
    const [ix, iy] = point(inner, index * 30 + 15); ctx.lineTo(ix!, iy!); ctx.arc(180, 180, inner, end, start, true); ctx.closePath()
  }
  for (const [index, labels] of CIRCLE_OF_FIFTHS.entries()) for (let ring = 0; ring < 2; ring++) {
    const target = circleKeyTarget(labels[0], key), paired = target === current, selected = paired && (ring === 1) === minor
    wedge(ring ? 74 : 122, ring ? 122 : 172, index)
    ctx.fillStyle = selected ? '#176e6e' : paired ? '#d5e9e1' : ring ? '#edf2ee' : '#fff'; ctx.fill()
    ctx.strokeStyle = '#d3dfd9'; ctx.lineWidth = 1; ctx.stroke()
    const [x, y] = point(ring ? 98 : 147, index * 30)
    ctx.fillStyle = selected ? '#fff' : '#315b5d'; ctx.font = `600 ${ring ? 15 : 19}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(labels[ring]!, x!, y!)
  }
  const original = CIRCLE_OF_FIFTHS.findIndex(([major]) => circleKeyTarget(major, key) === keyPitchClass(key))
  wedge(minor ? 74 : 122, minor ? 122 : 172, original); ctx.strokeStyle = '#244e50'; ctx.lineWidth = 3.5; ctx.stroke(); ctx.restore()
}
