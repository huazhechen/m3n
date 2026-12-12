import { measureHighlightBounds } from './score-measure-highlight'

const svgNamespace = 'http://www.w3.org/2000/svg'

export function createSightReadingCursor(groups: readonly SVGGElement[][], durations: readonly number[][], nextAttack?: SVGGElement) {
  const attacks = groups.map(group => group[0]!)
  const measures = new Set([...groups.flat(), ...(nextAttack ? [nextAttack] : [])].map(note => note.closest<SVGGElement>('g.measure')!))
  const starts = new Map<Element, { measure: SVGGElement; left: number; end: number; y: number; height: number }>()
  for (const measure of measures) {
    const bounds = measureHighlightBounds(measure)!
    const staff = measure.querySelector<SVGGraphicsElement>('.staff-line')!.getBBox()
    const signature = measure.querySelector<SVGGElement>('.staff-signature')?.getBBox()
    const heads = [...measure.querySelectorAll<SVGGElement>('g.note[id] > .notehead')]
    const headBounds = heads.map(head => head.getBBox())
    const centers = headBounds.map(head => head.x + head.width / 2)
    // Partition the written notes by the gap between their heads. A tied
    // continuation has a head but no answer, so its area stays with the attack.
    for (const [index, head] of heads.entries()) {
      const left = index ? (centers[index - 1]! + centers[index]!) / 2
        : Math.min(headBounds[0]!.x, Math.max(staff.x, signature ? signature.x + signature.width : staff.x))
      for (let note = head.parentElement; note?.matches('g.note[id]'); note = note.parentElement) {
        starts.set(note, { measure, left, end: staff.x + staff.width, y: bounds.y, height: bounds.height })
      }
    }
  }
  const windows = groups.map((group, index) => {
    const next = starts.get(attacks[index + 1] ?? nextAttack!)
    const segments: Array<{ measure: SVGGElement; left: number; right: number; y: number; height: number; duration: number }> = []
    for (const [position, note] of group.entries()) {
      const start = starts.get(note)
      if (!start) throw new Error('练习音符缺少游标位置')
      const previous = segments.at(-1)
      if (previous?.measure === start.measure) {
        previous.duration += durations[index]![position]!
      } else {
        segments.push({ ...start, right: next?.measure === start.measure ? next.left : start.end,
          duration: durations[index]![position]! })
      }
    }
    return segments
  })
  const document = attacks[0]!.ownerDocument
  const band = document.createElementNS(svgNamespace, 'rect')
  const line = document.createElementNS(svgNamespace, 'line')
  band.classList.add('sight-reading-note-band')
  line.classList.add('sight-reading-time-cursor')
  let active: object | undefined
  return {
    show(index: number, fraction: number) {
      const segments = windows[index]!
      const total = segments.reduce((sum, segment) => sum + segment.duration, 0)
      let elapsed = fraction * total
      let segment = segments[0]!
      for (const candidate of segments) {
        segment = candidate
        if (elapsed < candidate.duration || candidate === segments.at(-1)) break
        elapsed -= candidate.duration
      }
      const { measure, left, right, y, height, duration } = segment
      if (active !== segment) {
        active = segment
        for (const [name, value] of Object.entries({ x: left, y, width: right - left, height })) band.setAttribute(name, String(value))
        line.setAttribute('y1', String(y))
        line.setAttribute('y2', String(y + height))
        if (band.parentNode !== measure) {
          measure.prepend(band)
          measure.append(line)
        }
      }
      const x = String(left + (right - left) * Math.min(1, elapsed / duration))
      line.setAttribute('x1', x)
      line.setAttribute('x2', x)
    },
    clear() {
      active = undefined
      band.remove()
      line.remove()
    },
  }
}
