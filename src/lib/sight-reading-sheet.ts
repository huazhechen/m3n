import { prepareStaffView } from './staff-view'
import { describePracticeNotes, type NoteDetail } from './sight-reading-history'
import { compileScorePerformance, parseM3NDocument, type PerformanceNote } from '@m3n/notation'
import type { StartupBeat } from '@m3n/score-renderer/startup-cue'
import { scoreInkBounds } from './score-ink-bounds'
import { markStartupBeat } from './score-measure-highlight'
import { createSightReadingCursor } from './sight-reading-cursor'
import { SIGHT_READING_ROW_ENDS, type SightReadingProgress, type SightReadingRound } from './sight-reading'

type NoteGroups = SVGGElement[][]
type Rendering = { svg: SVGSVGElement; groups: NoteGroups; durations: number[][]; notes: PerformanceNote[]; details: NoteDetail[]; music: SightReadingRound }
const scoreWidth = 400
const streamRowHeight = 88
export const SIGHT_READING_STREAM_SIZE = { width: scoreWidth, height: streamRowHeight * SIGHT_READING_ROW_ENDS.length }

export type SightReadingSheet = {
  update: (progress: SightReadingProgress) => void
  show: (index: number, fraction: number) => void
  review?: (index: number) => void
  clear: () => void
  startup: (beat: StartupBeat | null) => void
}

export async function engraveSightReading(music: SightReadingRound, timed: boolean, continuous: boolean, continuation = false): Promise<Rendering> {
  const score = music.selection?.document ?? parseM3NDocument(music.source)
  const render = await prepareStaffView(score, {
    transpose: music.selection?.transpose, interactive: timed || continuous || Boolean(music.selection),
    width: scoreWidth, pageMargin: 8, paged: false,
    fixedLineEnds: music.selection ? undefined : SIGHT_READING_ROW_ENDS,
  }, { continuation: continuous && continuation })
  const [svg] = render(false)
  if (!svg) throw new Error('练习谱为空')
  const engraved = new Map([...svg.querySelectorAll<SVGGElement>(music.meter ? 'g.note[id], g.rest[id]' : 'g.note[id], g.chord[id]')].map(note => [note.id, note]))
  const performance = music.selection?.performance ?? compileScorePerformance(score)
  if (music.selection && performance.notes.some(note => note.pitch === 0)) {
    for (const rest of svg.querySelectorAll<SVGGElement>('g.rest[id]')) engraved.set(rest.id, rest)
    svg.querySelectorAll<SVGGElement>('g.multi-rest').forEach((rest, i) => {
      rest.id = 'multi-' + i
      engraved.set(rest.id, rest)
    })
  }
  const { elements } = performance
  const notes = music.meter ? [
    ...performance.notes,
    ...elements.filter(element => engraved.get(element.xmlId)?.matches('g.rest'))
      .map(({ start, end }) => ({ start, end, pitch: 0, velocity: 0, channel: 0 })),
  ].sort((a, b) => a.start - b.start) : performance.notes
  if (notes.length !== music.answers.length) throw new Error('练习音符数与答案数不符')
  const attackIndexes = new Map(notes.map((note, index) => [note.start, index]))
  const groups: NoteGroups = notes.map(() => [])
  const durations: number[][] = notes.map(() => [])
  let attackIndex = -1
  // Tuplet attacks are separate. Tied continuations share their attack's feedback.
  for (const { start, end, xmlId, tupletSlot } of elements) {
    const target = engraved.get(tupletSlot === undefined ? xmlId : `${xmlId}-n${tupletSlot + 1}`)
    const attack = attackIndexes.get(start)
    if (attack !== undefined) {
      if (!target || notes[attack]!.pitch !== music.answers[attack]!.midi) throw new Error('练习音符无法和谱面对齐')
      attackIndex = attack
    }
    if (target && attackIndex >= 0) {
      groups[attackIndex]!.push(target)
      durations[attackIndex]!.push(end - start)
    }
  }
  if (groups.some(group => !group.length)) throw new Error('练习音符无法和谱面对齐')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('preserveAspectRatio', continuous ? 'xMidYMid meet' : 'xMidYMin meet')
  return { svg, groups, durations, notes, music, details: music.selection || music.meter ? notes.map(({ start, end }) => ({ start, end, rhythms: [] })) : describePracticeNotes(music) }
}

type Timing = NonNullable<SightReadingProgress['timing']>
const signals = {
  精准: ['#16834b', 'M-2.7 0l1.8 1.9 3.7-4'],
  稍早: ['#ffcc38', 'M1.5-2.7L-1.5 0l3 2.7'],
  稍晚: ['#ffcc38', 'M-1.5-2.7L1.5 0l-3 2.7'],
  过早: ['#cb3038', 'M1.5-2.7L-1.5 0l3 2.7'],
  过晚: ['#cb3038', 'M-1.5-2.7L1.5 0l-3 2.7'],
  误拍: ['#cb3038', 'M-2-2L2 2M2-2L-2 2'],
  漏拍: ['#cb3038', 'M-2-2L2 2M2-2L-2 2'],
} as const
const lights = new WeakMap<SVGGElement, SVGGElement>()

function showTiming(note: SVGGElement, timing: Timing) {
  const previous = lights.get(note)
  if (previous && (previous.dataset.timing === timing || timing === '漏拍')) return
  const system = note.closest<SVGGElement>('g.system')
  const head = note.querySelector<SVGGraphicsElement>('.notehead [data-m3n-glyph], .rest-symbol [data-m3n-glyph], .multi-rest > path')
  const matrix = system?.getCTM()
  const glyph = head?.getCTM()
  if (!system || !head || !matrix || !glyph) return
  const relative = matrix.inverse().multiply(glyph)
  const bounds = head.getBBox()
  const x = relative.e + relative.a * (bounds.x + bounds.width / 2)
  const top = (scoreInkBounds(system) ?? system.getBBox()).y
  const ns = 'http://www.w3.org/2000/svg'
  const light = document.createElementNS(ns, 'g')
  light.dataset.timing = timing
  light.setAttribute('pointer-events', 'none')
  light.setAttribute('transform', `translate(${x} ${top - 9}) scale(1.55)`)
  const [fill, d] = signals[timing]
  const circle = document.createElementNS(ns, 'circle')
  circle.setAttribute('r', '5')
  circle.setAttribute('fill', fill)
  const mark = document.createElementNS(ns, 'path')
  mark.setAttribute('d', d)
  mark.setAttribute('fill', 'none')
  mark.setAttribute('stroke', timing.startsWith('稍') ? '#593600' : 'white')
  mark.setAttribute('stroke-width', '1.4')
  mark.setAttribute('stroke-linecap', 'round')
  light.append(circle, mark)
  previous?.remove()
  system.append(light)
  lights.set(note, light)
}

// Keep feedback outside the glyph so the written degree stays visible.
function showAnswerMark(note: SVGGElement, feedback: string | undefined) {
  note.querySelector('.sight-reading-answer-mark')?.remove()
  if (feedback !== 'correct' && feedback !== 'incorrect') return
  const head = note.querySelector<SVGGElement>('.notehead')
  const glyph = head?.querySelector<SVGGElement>('[data-m3n-glyph]')
  const parent = note.getCTM()
  const matrix = glyph?.getCTM()
  if (!head || !glyph || !parent || !matrix) return
  const relative = parent.inverse().multiply(matrix)
  const width = glyph.getBBox().width * relative.a
  const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  mark.setAttribute('class', 'sight-reading-answer-mark')
  mark.setAttribute('aria-hidden', 'true')
  mark.setAttribute('transform', `translate(${relative.e + width / 2} ${relative.f + width * 1.15}) scale(${width / 10})`)
  mark.setAttribute('d', feedback === 'correct' ? 'M-3 0l2 2 4-5' : 'M-2.5-2.5l5 5m0-5l-5 5')
  note.append(mark)
}

function updateFeedback(groups: NoteGroups, offset: number, progress: SightReadingProgress, missed: Set<number>, timed: boolean, colored: boolean) {
  for (const [localIndex, group] of groups.entries()) {
    const index = offset + localIndex
    const current = index === progress.index
    const wrong = missed.has(index) || (current && progress.rejected !== undefined)
    const correct = index < progress.index || (current && progress.accepted) || (progress.acceptedNext && index === progress.index + 1)
    if (progress.rhythm) {
      const timing = index === progress.timingIndex ? progress.timing : undefined
      if (timing && !(correct && timing.startsWith('过'))) showTiming(group[0]!, timing)
      else if (wrong) showTiming(group[0]!, '漏拍')
    }
    const feedback = wrong ? 'incorrect' : correct ? 'correct' : current ? 'current' : undefined
    if (colored && group[0]!.dataset.noteFeedback !== feedback) showAnswerMark(group[0]!, feedback)
    group[0]!.classList.toggle('sight-reading-current', current)
    for (const note of group) {
      if (feedback) note.dataset.noteFeedback = feedback
      else delete note.dataset.noteFeedback
    }
    const ring = group[0]!.querySelector('.sight-reading-current-ring, .sight-reading-error-ring')
    if (current && !progress.accepted && !(timed && wrong)) {
      const className = !timed && progress.rejected !== undefined ? 'sight-reading-error-ring' : 'sight-reading-current-ring'
      if (ring) ring.setAttribute('class', className)
      else reviewSightReadingNote(groups, localIndex, className)
    } else ring?.remove()
  }
}

export function mountSightReadingSheet(host: HTMLElement, rendering: Rendering, timed: boolean): SightReadingSheet {
  const { svg, groups, durations } = rendering
  const colored = host.dataset.degreeColors === 'true'
  host.replaceChildren(svg)
  const follow = rendering.music.selection ? followScoreRows(svg) : undefined
  let previousIndex = 0
  const cursor = timed ? createSightReadingCursor(groups, durations) : undefined
  return {
    review: index => follow?.(groups[index]?.[0]),
    update(progress) {
      follow?.(groups[progress.index]?.[0])
      const start = Math.max(0, previousIndex - 1)
      updateFeedback(groups.slice(start, progress.index + 2), start, progress, new Set(progress.missed), timed, colored)
      previousIndex = progress.index
    },
    show: (index, fraction) => cursor?.show(index, fraction),
    clear: () => cursor?.clear(),
    startup: beat => markStartupBeat(groups[0]![0]!.closest<SVGGElement>('g.measure')!, beat),
  }
}

// A selected passage has a finite timeline. Keep the full SVG for mistake review,
// and move a four-system window as the current attack crosses a line break.
function followScoreRows(svg: SVGSVGElement) {
  const systems = [...svg.querySelectorAll<SVGGElement>('g.system')]
  const visible = SIGHT_READING_ROW_ENDS.length
  if (systems.length <= visible) return
  const tops = systems.map(system => {
    const wrapper = system.parentElement as unknown as SVGGElement
    const matrix = wrapper.transform.baseVal.consolidate()!.matrix
    return matrix.f + matrix.d * system.getBBox().y - 4
  })
  const box = svg.viewBox.baseVal
  const height = box.height
  const windowHeight = Math.max(...tops.map((top, i) => (tops[i + visible] ?? height) - top))
  box.height = windowHeight
  let previous = -1
  return (note?: SVGGElement) => {
    const system = note?.closest<SVGGElement>('g.system')
    if (!system) return
    const row = systems.indexOf(system)
    if (row === previous) return
    previous = row
    const y = Math.min(height - windowHeight, tops[row]!)
    svg.style.overflow = 'visible'
    const container = svg.parentElement!
    const scale = Math.min(container.clientWidth / box.width, container.clientHeight / windowHeight)
    const offset = (box.y - y) * scale
    box.y = y
    if (svg.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      svg.animate([{ transform: `translateY(${-offset}px)` }, { transform: 'translateY(0)' }], { duration: 420, easing: 'ease-out' })
  }
}

export function reviewSightReadingNote(groups: NoteGroups, index: number, className = 'sight-reading-review-ring') {
  const head = groups[index]?.[0]?.querySelector<SVGGElement>('.notehead, .rest-symbol, .multi-rest > path')
  const glyph = head?.matches('path') ? head : head?.querySelector<SVGGElement>('[data-m3n-glyph]')
  if (!head || !glyph) return
  const headMatrix = head.getCTM()
  const glyphMatrix = glyph.getCTM()
  if (!headMatrix || !glyphMatrix) return
  const { x, width } = head.getBBox()
  // The glyph origin is at the pitch. Its font bounds also include ascenders and descenders.
  const y = head === glyph ? head.getBBox().y + head.getBBox().height / 2 : headMatrix.inverse().multiply(glyphMatrix).f
  const heads = [...head.closest('g.system')!.querySelectorAll<SVGGElement>('g.note[id] > .notehead, g.rest[id] > .rest-symbol, .multi-rest > path')]
  const position = heads.indexOf(head)
  const center = headMatrix.a * (x + width / 2) + headMatrix.e
  let radius = width * .85
  for (const neighbour of [heads[position - 1], heads[position + 1]]) {
    if (!neighbour) continue
    const bounds = neighbour.getBBox()
    const matrix = neighbour.getCTM()
    if (!matrix) continue
    const left = matrix.a * bounds.x + matrix.e
    const right = matrix.a * (bounds.x + bounds.width) + matrix.e
    const distance = neighbour === heads[position - 1] ? center - right : left - center
    // Leave room for half of the two-unit stroke and a small gap.
    radius = Math.min(radius, distance / Math.abs(headMatrix.a) - 1.5)
  }
  radius = Math.max(0, radius)
  const ring = head.ownerDocument.createElementNS(head.namespaceURI, 'ellipse')
  ring.setAttribute('class', className)
  ring.setAttribute('aria-hidden', 'true')
  ring.setAttribute('cx', String(x + width / 2))
  ring.setAttribute('cy', String(y))
  ring.setAttribute('rx', String(radius))
  ring.setAttribute('ry', String(width * .75))
  if (head === glyph) head.before(ring)
  else head.prepend(ring)
  return () => ring.remove()
}

type Row = {
  svg: SVGSVGElement
  groups: NoteGroups
  durations: number[][]
  nextAttack?: SVGGElement
  notes: PerformanceNote[]
  details: NoteDetail[]
  answers: SightReadingRound['answers']
  start: number
  end: number
  cursor?: ReturnType<typeof createSightReadingCursor>
}

function splitRows({ svg, groups, durations, notes, music, details }: Rendering, offset: number): Row[] {
  const systems = [...svg.querySelectorAll<SVGGElement>('g.system')]
  if (systems.length !== SIGHT_READING_ROW_ENDS.length) throw new Error('无限练习行数不符')
  let start = 0
  return systems.map((system, row) => {
    const end = row + 1 === systems.length ? groups.length : groups.findIndex(group => systems[row + 1]!.contains(group[0]!))
    if (end <= start) throw new Error('无法定位无限练习的谱行')
    const wrapper = system.parentElement as unknown as SVGGElement
    const matrix = wrapper.transform.baseVal.consolidate()!.matrix
    const ink = scoreInkBounds(system)!
    const center = matrix.f + matrix.d * (ink.y + ink.height / 2)
    const image = svg.cloneNode(false) as SVGSVGElement
    // Only the vertical origin varies. Equal viewports and viewBoxes keep the
    // same scale even when a short landscape viewport limits the row height.
    image.setAttribute('viewBox', `0 ${center - streamRowHeight / 2} ${scoreWidth} ${streamRowHeight}`)
    image.setAttribute('height', String(streamRowHeight))
    image.dataset.sightReadingRow = String(offset + start)
    // Batches have local engraving IDs. Keep IDs unique in the rolling viewport.
    for (const member of wrapper.querySelectorAll<SVGElement>('[id]')) member.id = `sight-${offset}-${member.id}`
    image.append(wrapper)
    const firstBeat = notes[start]!.start
    const result: Row = { svg: image, start: offset + start, end: offset + end, groups: groups.slice(start, end), durations: durations.slice(start, end), nextAttack: groups[end]?.[0],
      notes: notes.slice(start, end).map(note => ({ ...note, start: note.start - firstBeat, end: note.end - firstBeat })),
      answers: music.answers.slice(start, end), details: details.slice(start, end) }
    start = end
    return result
  })
}

const visibleRows = SIGHT_READING_ROW_ENDS.length
const rowHeightPercent = 100 / visibleRows
const scrollMilliseconds = 1800

export function mountSightReadingStream(host: HTMLElement, first: Rendering, timed: boolean, next: () => SightReadingRound,
  onNotes: (notes: readonly PerformanceNote[], answers: SightReadingRound['answers'], details: NoteDetail[], ends: number[]) => void,
  onDiscard: (index: number) => void, onError: (message?: string) => void) {
  const colored = host.dataset.degreeColors === 'true'
  const track = document.createElement('div')
  track.className = 'sight-reading-track'
  track.style.setProperty('--sight-reading-row-height', `${rowHeightPercent}%`)
  host.replaceChildren(track)
  const rows: Row[] = []
  let queue = splitRows(first, 0)
  let total = first.notes.length
  let pending: SightReadingRound | undefined
  let loading = false
  let failed = false
  let active = true
  let currentCursor: Row | undefined
  let frame: number | undefined
  let progress: SightReadingProgress = { index: 0, errors: 0, missed: [] }

  function fill() {
    while (rows.length <= visibleRows && queue.length) {
      const row = queue.shift()!
      track.append(row.svg)
      rows.push(row)
      updateFeedback(row.groups, row.start, progress, new Set(progress.missed), timed, colored)
      onNotes(row.notes, row.answers, row.details, [row.answers.length])
    }
    if (!active || loading || failed || rows.length > visibleRows) return
    loading = true
    pending ??= next()
    void engraveSightReading(pending, timed, true, true).then(rendering => {
      if (!active) return
      queue = splitRows(rendering, total)
      total += rendering.notes.length
      pending = undefined
      loading = false
      fill()
      scroll()
    }).catch(error => {
      if (!active) return
      loading = false
      failed = true
      onError(String(error))
    })
  }

  function scroll() {
    const first = rows[0]
    if (frame !== undefined || !first || progress.index < first.end || rows.length <= visibleRows) return
    const duration = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : scrollMilliseconds
    const start = performance.now()
    const draw = (now: number) => {
      const fraction = duration ? Math.max(0, Math.min(1, (now - start) / duration)) : 1
      if (fraction < 1) {
        track.style.transform = `translate3d(0, -${rowHeightPercent * fraction * fraction * (3 - 2 * fraction)}%, 0)`
        frame = requestAnimationFrame(draw)
        return
      }
      // Removing the translated-out row and resetting the track in the same frame
      // places all surviving SVGs at exactly the same screen coordinates.
      if (currentCursor === first) clear()
      first.svg.remove()
      rows.shift()
      track.style.transform = ''
      frame = undefined
      onDiscard(first.end)
      fill()
      scroll()
    }
    frame = requestAnimationFrame(draw)
  }

  function clear() {
    currentCursor?.cursor?.clear()
    currentCursor = undefined
  }

  try { fill() } catch (error) { active = false; throw error }
  return {
    update(nextProgress: SightReadingProgress) {
      progress = nextProgress
      const missed = new Set(progress.missed)
      for (const row of rows) updateFeedback(row.groups, row.start, progress, missed, timed, colored)
      scroll()
    },
    show(index: number, fraction: number) {
      const row = rows.find(row => row.start <= index && index < row.end)
      if (currentCursor !== row) clear()
      currentCursor = row
      if (row && timed) {
        row.cursor ??= createSightReadingCursor(row.groups, row.durations, row.nextAttack)
        row.cursor.show(index - row.start, fraction)
      }
    },
    clear,
    startup(beat: StartupBeat | null) {
      const measure = rows[0]?.groups[0]?.[0]?.closest<SVGGElement>('g.measure')
      if (measure) markStartupBeat(measure, beat)
    },
    retry() {
      failed = false
      onError()
      fill()
    },
    dispose() {
      active = false
      if (frame !== undefined) cancelAnimationFrame(frame)
      host.replaceChildren()
    },
  }
}
