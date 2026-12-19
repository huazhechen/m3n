import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { element, setNumericPath, type Ink } from './layout-svg.js'
import { staffMusicSize } from './staff-music-font.js'

/** A tapered bow clears local ink with its lower curved edge. */
export function staffSlur(left: number, right: number, staffTop: number, obstacles: readonly Ink[], attachmentGap = scoreLayoutConfig.staff.attachmentGap,
  endpoints: { left: number; right: number; openStart?: boolean; openEnd?: boolean } = { left: staffTop, right: staffTop }) {
  if (right <= left) return element('g', { class: 'slur' })
  const width = right - left, space = staffMusicSize() / 4, span = width / space
  const gap = attachmentGap / scoreLayoutConfig.staff.engine.scale
  const height = space * Math.min(2.4, Math.max(.9, .75 + .22 * Math.sqrt(span)))
  const thickness = space * Math.min(.28, .22 + .004 * span)
  // Endpoints follow high notes independently. Lift the lower endpoint only
  // when necessary to bound the slope; keep the bow above the staff rules.
  let start = Math.min(staffTop, endpoints.left) - gap
  let end = Math.min(staffTop, endpoints.right) - gap
  const maximumDelta = width * scoreLayoutConfig.staff.slurMaximumEndpointSlope
  start = Math.min(start, end + maximumDelta)
  end = Math.min(end, start + maximumDelta)
  const delta = end - start
  const fraction = width / (width + space * 4)
  const from = endpoints.openStart ? endpoints.openEnd ? .25 : 1 - fraction : 0
  const to = endpoints.openEnd ? endpoints.openStart ? .75 : fraction : 1
  const curve = (t: number, rise: number) => {
    const u = from + t * (to - from)
    return start + delta * u - 3 * rise * u * (1 - u)
  }
  const slope = (t: number, rise: number) => (delta - 3 * rise * (1 - 2 * (from + t * (to - from)))) * (to - from)
  // Both edges are convex quadratics because x is linear in t. The lower
  // edge's maximum on an obstacle interval is exactly at one of its ends.
  let lift = 0
  for (const obstacle of obstacles) {
    if (obstacle.right <= left || obstacle.left >= right) continue
    const a = Math.max(0, (obstacle.left - left) / width)
    const b = Math.min(1, (obstacle.right - left) / width)
    lift = Math.max(lift, Math.max(curve(a, height - thickness), curve(b, height - thickness)) + gap - obstacle.top)
  }
  start -= lift; end -= lift
  // Bound every short slice analytically, including the shifted upper vertex.
  // The same exact curve drives both drawing and collision geometry.
  const count = Math.max(1, Math.ceil(width / scoreLayoutConfig.staff.engine.slurInkSlice))
  const vertex = ((3 * height - delta) / (6 * height) - from) / (to - from)
  const boxes: Ink[] = []
  let lowerStart = curve(0, height - thickness)
  for (let i = 0; i < count; i++) {
    const a = i / count, b = (i + 1) / count
    const peak = Math.max(a, Math.min(b, vertex))
    const lowerEnd = curve(b, height - thickness)
    boxes.push({ left: left + width * a, right: left + width * b,
      top: curve(peak, height),
      bottom: Math.max(lowerStart, lowerEnd) })
    lowerStart = lowerEnd
  }
  let serialized: string | undefined
  const primitive = {
    boxes,
    text() {
      if (serialized !== undefined) return serialized
      const outerStart = curve(0, height), outerEnd = curve(1, height)
      const innerStart = curve(0, height - thickness), innerEnd = curve(1, height - thickness)
      return serialized = endpoints.openStart || endpoints.openEnd
        ? `M${left} ${outerStart} C${left + width / 3} ${outerStart + slope(0, height) / 3} ${right - width / 3} ${outerEnd - slope(1, height) / 3} ${right} ${outerEnd} L${right} ${innerEnd} C${right - width / 3} ${innerEnd - slope(1, height - thickness) / 3} ${left + width / 3} ${innerStart + slope(0, height - thickness) / 3} ${left} ${innerStart} Z`
        : `M${left} ${start} C${left + width / 3} ${start + delta / 3 - height} ${right - width / 3} ${end - delta / 3 - height} ${right} ${end} C${right - width / 3} ${end - delta / 3 - height + thickness} ${left + width / 3} ${start + delta / 3 - height + thickness} ${left} ${start} Z`
    },
  }
  const path = element('path', { d: '', fill: '#000' })
  setNumericPath(path, primitive)
  path.pathInk = { get d() { return primitive.text() }, boxes }
  return element('g', { class: 'slur' }, [path])
}
