import { measureHighlightBounds } from './score-measure-highlight'

const svgNamespace = 'http://www.w3.org/2000/svg'

export function createSightReadingCursor(attacks: readonly SVGGElement[]) {
  const measures = new Set(attacks.map(note => note.closest<SVGGElement>('g.measure')!))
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
  const windows = attacks.map((note, index) => {
    const start = starts.get(note)
    if (!start) throw new Error('练习音符缺少游标位置')
    const next = starts.get(attacks[index + 1]!)
    return { ...start, right: next?.measure === start.measure ? next.left : start.end }
  })
  const document = attacks[0]!.ownerDocument
  const band = document.createElementNS(svgNamespace, 'rect')
  const line = document.createElementNS(svgNamespace, 'line')
  band.classList.add('sight-reading-note-band')
  line.classList.add('sight-reading-time-cursor')
  let active = -1
  function show(index: number, fraction: number) {
    const { measure, left, right, y, height } = windows[index]!
    if (active !== index) {
      active = index
      for (const [name, value] of Object.entries({ x: left, y, width: right - left, height })) band.setAttribute(name, String(value))
      line.setAttribute('y1', String(y))
      line.setAttribute('y2', String(y + height))
      if (band.parentNode !== measure) {
        measure.prepend(band)
        measure.append(line)
      }
    }
    const x = String(left + (right - left) * fraction)
    line.setAttribute('x1', x)
    line.setAttribute('x2', x)
  }
  return {
    show,
    waitForStart(onStart: () => void) {
      show(0, 0)
      const target = band.cloneNode(false) as SVGRectElement
      target.setAttribute('class', 'sight-reading-start-note')
      target.setAttribute('role', 'button')
      target.setAttribute('tabindex', '0')
      target.setAttribute('aria-label', '从第一个音符开始')
      const start = () => {
        if (!target.isConnected) return
        target.remove()
        onStart()
      }
      target.addEventListener('click', start)
      target.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        start()
      })
      windows[0]!.measure.append(target)
      return () => target.remove()
    },
    clear() {
      active = -1
      band.remove()
      line.remove()
    },
  }
}
