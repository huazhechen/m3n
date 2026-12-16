import { nativeSvgNumber as n } from './native-svg-number.js'
import { nativeArcEntrySpan, nativeStyle } from './native-style.js'
import type { NativeRelation, NativeSystem } from './native-layout-model.js'
import { prepareNativeArc, nativeArcInkLift } from './native-curve.js'
import { nativeTiePortTop } from './native-note-metrics.js'
import { placedNativeControlInk } from './native-controls.js'
import type { NativeGlyph } from './native-model.js'
import type { NativeInk } from './native-ink.js'

type RelationLaneContext={members:NativeGlyph[];pieces?:NativeInk[]}
const relationContexts=new WeakMap<NativeSystem,Map<string,RelationLaneContext>>()
/** Coordinates and inner music stay fixed throughout the relation pass. */
export function cacheNativeArcObstacles(system:NativeSystem){relationContexts.set(system,new Map())}
export function releaseNativeArcObstacles(system:NativeSystem){relationContexts.delete(system)}
export function nativeRelationMembers(system:NativeSystem,lane:string):NativeGlyph[] {
  const cache=relationContexts.get(system),saved=cache?.get(lane)
  if(saved)return saved.members
  const members=system.measures.flatMap(measure=>measure.columns.flatMap(column=>column.glyphs)).filter(glyph=>glyph.lane===lane)
  cache?.set(lane,{members});return members
}
export function nativeArcObstacles(system:NativeSystem,lane:string):NativeInk[] {
  const members=nativeRelationMembers(system,lane),saved=relationContexts.get(system)?.get(lane)
  if(saved?.pieces)return saved.pieces
  const pieces=members.flatMap(glyph=>[
    ...(glyph.musicInk ?? []).map(piece=>({left:glyph.x+piece.left,right:glyph.x+piece.right,top:piece.top,bottom:piece.bottom})),
    ...glyph.controls.flatMap(placedNativeControlInk),
  ])
  if(saved)saved.pieces=pieces
  return pieces
}

export type NativeArcCommand =
  | { op: 'M' | 'L'; x: number; y: number }
  | { op: 'Q'; cx: number; cy: number; x: number; y: number }
  | { op: 'C'; cx1: number; cy1: number; cx2: number; cy2: number; x: number; y: number }
  | { op: 'Z' }
export type NativeArc = { commands: NativeArcCommand[]; left: number; right: number; top: number; height: number; slicer?: ReturnType<typeof prepareNativeArc> }

/** Closed musical ribbons in coordinates relative to the lane's baseline.
 * Measurement and SVG consume the same geometry, including split-line tails.
 */
export function nativeArcGeometry(relation: NativeRelation, system: NativeSystem): NativeArc {
  const members = nativeRelationMembers(system,relation.first.lane)
  const firstMeasureHere = system.measures.find(measure => measure.columns.some(column => column.glyphs.includes(relation.first)))
  const lastMeasureHere = system.measures.find(measure => measure.columns.some(column => column.glyphs.includes(relation.last)))
  const firstHere = members.includes(relation.first) && !relation.openStart, lastHere = members.includes(relation.last) && !relation.openEnd
  const selected = members.filter(glyph => relation.first.event && relation.last.event && glyph.event
    && relation.first.event.sourceStart <= glyph.event.sourceStart && glyph.event.sourceStart <= relation.last.event.sourceStart)
  const covered = selected.length ? selected : members
  const automaticHeight = (peer: NativeRelation) => {
    const tie = peer.kind === 'tie'
    const ratio = Math.min(1, Math.abs((peer.last.naturalX ?? peer.last.x) - (peer.first.naturalX ?? peer.first.x)) / (tie ? (nativeStyle.music * 3) : (nativeStyle.music * 2.3)))
    return (tie ? (nativeStyle.music * .3) : (nativeStyle.music * .5)) * ratio * (2 - ratio)
  }
  const endpoints = [firstHere ? relation.first : undefined, lastHere ? relation.last : undefined].filter(glyph => glyph !== undefined)
  const port = -Math.max(0, ...(endpoints.length ? endpoints : covered).map(nativeTiePortTop))
  const thickness = nativeStyle.music * (relation.kind === 'tie' ? .07 : 0.09)
  let commands: NativeArcCommand[] = []
  // A continuation begins at the music cell's allocated edge, just as its
  // open right end reaches the system boundary. Glyph side bearings must not
  // indent this edge; the real ink still participates in collision checks.
  const left = firstHere ? relation.first.x : relation.openStart && firstMeasureHere
    ? Math.max(firstMeasureHere.start, relation.first.x - (relation.first.arcEntry ?? nativeArcEntrySpan()))
    : system.arcContinuationLeft ?? Math.min(...members.map(glyph => glyph.x - (glyph.musicLeft ?? glyph.left)))
  const right = lastHere ? relation.last.x : relation.openEnd && lastMeasureHere ? lastMeasureHere.end : system.measures.at(-1)!.end
  const complete = firstHere && lastHere
  // Scale the rise to this local span. A broken phrase retains its open
  // continuation edge instead of acquiring another note-shaped endpoint.
  const localSpan = Math.max(0, right - left)
  const firstMeasure = system.measures[0]!, lastMeasure = system.measures.at(-1)!
  const naturalLeft = firstHere ? relation.first.naturalX : relation.openStart && firstMeasureHere ? firstMeasureHere.naturalStart
    : firstMeasure.continuation ? firstMeasure.columns[0]?.naturalStart : firstMeasure.naturalStart
  const naturalRight = lastHere ? relation.last.naturalX : relation.openEnd && lastMeasureHere ? lastMeasureHere.naturalEnd
    : lastMeasure.lastFragment ? lastMeasure.naturalEnd : lastMeasure.columns.at(-1)?.naturalEnd
  // Fix the profile before justification. Stretch affects x coordinates only;
  // exact collision resolution may still lift the finished ribbon as a whole.
  const leading = !firstHere && system.arcContinuationLeft !== undefined
    ? Math.max(0, nativeArcEntrySpan() - (members[0]!.musicLeft ?? members[0]!.left)) : 0
  const naturalSpan = naturalLeft !== undefined && naturalRight !== undefined
    ? Math.max(0, naturalRight - naturalLeft) + leading : localSpan
  const tie = relation.kind === 'tie'
  let height = complete ? automaticHeight(relation)
    : tie ? Math.min(nativeStyle.music * .3, nativeStyle.music * .3 * Math.sqrt(naturalSpan / (nativeStyle.music * 3)))
      : Math.min(nativeStyle.music * .7, nativeStyle.music * .2 + nativeStyle.music * .09 * Math.sqrt(naturalSpan / nativeStyle.music))
  // Complete arcs and ties use tapered bows. Ties have a flatter, thinner profile and
  // never inherit a neighbouring slur's phrase height or a horizontal band.
  const run = localSpan / 4, outer = height * 4 / 3, inner = Math.max(0, height - thickness) * 4 / 3
  commands = [{ op: 'M', x: left, y: port },
    { op: 'C', cx1: left + run, cy1: port - outer, cx2: right - run, cy2: port - outer, x: right, y: port },
    { op: 'C', cx1: right - run, cy1: port - inner, cx2: left + run, cy2: port - inner, x: left, y: port }, { op: 'Z' }]
  if (!complete) {
    // Fit a partial bow to the local span, with a virtual continuation of
    // music-size extension. Long fragments can include the apex; short fragments
    // remain shoulders/tails rather than stretching an obligatory half bow.
    const upper = port - height, lower = upper + thickness
    if (firstHere || lastHere) {
      const fraction = naturalSpan / (naturalSpan + nativeStyle.music * (tie ? 1.5 : 4))
      const from = firstHere ? 0 : 1 - fraction, to = lastHere ? 1 : fraction
      const span = to - from, rise = height
      const edge = (h: number) => {
        const y = (t: number) => port - 4 * h * t * (1 - t)
        const slope = (t: number) => 4 * h * (2 * t - 1)
        return [y(from), y(from) + slope(from) * span / 3,
          y(to) - slope(to) * span / 3, y(to)] as const
      }
      const outside = edge(rise), inside = edge(Math.max(0, rise - thickness))
      commands = [
        { op: 'M', x: left, y: outside[0] },
        { op: 'C', cx1: left + localSpan / 3, cy1: outside[1],
          cx2: right - localSpan / 3, cy2: outside[2], x: right, y: outside[3] },
        { op: 'L', x: right, y: inside[3] },
        { op: 'C', cx1: right - localSpan / 3, cy1: inside[2],
          cx2: left + localSpan / 3, cy2: inside[1], x: left, y: inside[0] },
        { op: 'Z' },
      ]
      const peak = Math.max(from, Math.min(to, .5))
      height = 4 * rise * peak * (1 - peak)
    }
    else {
      // Intermediate systems retain a shallow, open bow. Both edges are
      // convex, so the same exact clearance bounds apply to all fragments.
      const bend = height / 4
      commands = [
        { op: 'M', x: left, y: upper + bend },
        { op: 'C', cx1: left + localSpan / 3, cy1: upper - bend / 3,
          cx2: right - localSpan / 3, cy2: upper - bend / 3, x: right, y: upper + bend },
        { op: 'L', x: right, y: lower + bend },
        { op: 'C', cx1: right - localSpan / 3, cy1: lower - bend / 3,
          cx2: left + localSpan / 3, cy2: lower - bend / 3, x: left, y: lower + bend },
        { op: 'Z' },
      ]
    }
  }
  // An interior note only needs to clear the ribbon at its actual horizontal
  // footprint. Its height must not become a new endpoint for the whole arc.
  const slicer = prepareNativeArc(commands)
  let lift = 0
  // Barlow's 3, 5 and 7 have wide flat tops. At a shallow slur tip the
  // tapered ribbon can merge with that horizontal stroke. Test the actual
  // inner curve an eighth of an em into the digit, lifting only the deficit.
  if (!tie) for (const glyph of endpoints) {
    const pitch = glyph.pitches.at(-1)
    if (!pitch || pitch.octave > 0 || glyph.sustain || glyph.markLayout?.length || !/^[357]$/.test(pitch.degree)) continue
    const inset = Math.min(nativeStyle.music / 8, localSpan / 2)
    const slice = slicer.slice(glyph === relation.first ? left + inset : right - inset)
    if (slice) lift = Math.max(lift, slice.bottom + nativeTiePortTop(glyph) + nativeStyle.music * .05)
  }
  for (const glyph of covered) {
    if (glyph === relation.first || glyph === relation.last) continue
    // The port belongs to the highest central musical primitive. Lower beams,
    // accidental padding and leading graces must not acquire that same height.
    const top = -(glyph.tieTop ?? glyph.musicTop ?? glyph.top)
    const tips = glyph.musicInk?.filter(piece => piece.left <= 0 && piece.right >= 0
      && Math.abs(piece.top - top) <= nativeStyle.music * 1e-6)
    const ranges = tips?.length ? tips.map(piece => ({ left: glyph.x + piece.left, right: glyph.x + piece.right }))
      : [{ left: glyph.x - (glyph.inkLeft ?? glyph.musicLeft ?? glyph.left), right: glyph.x + (glyph.inkRight ?? glyph.musicRight ?? glyph.right) }]
    for (const range of ranges) {
      const a = Math.max(left, range.left), b = Math.min(right, range.right)
      if (a > b) continue
      for (const x of [a, b]) {
        const slice = slicer.slice(x)
        if (slice) lift = Math.max(lift, slice.bottom + nativeTiePortTop(glyph))
      }
    }
  }
  // Controls and side music clear only the actual ribbon intersections. A
  // meter's empty corners must not become a tall rectangular obstacle.
  lift = nativeArcInkLift(commands, left, right, nativeArcObstacles(system,relation.first.lane), lift, slicer)
  if (lift > 0) commands = commands.map(command => {
    if (command.op === 'Z') return command
    if (command.op === 'C') return { ...command, y: command.y - lift, cy1: command.cy1 - lift, cy2: command.cy2 - lift }
    if (command.op === 'Q') return { ...command, y: command.y - lift, cy: command.cy - lift }
    return { ...command, y: command.y - lift }
  })
  // Keep operational preparation out of the public geometric value.
  return Object.defineProperty({ commands, left, right, top: height - port + lift, height }, 'slicer',
    { value: lift > 0 ? prepareNativeArc(commands) : slicer })
}

export function nativeArcPath(arc: NativeArc): string {
  return arc.commands.map(command => {
    if (command.op === 'Z') return 'Z'
    if (command.op === 'C') return `C${n(command.cx1)} ${n(command.cy1)} ${n(command.cx2)} ${n(command.cy2)} ${n(command.x)} ${n(command.y)}`
    if (command.op === 'Q') return `Q${n(command.cx)} ${n(command.cy)} ${n(command.x)} ${n(command.y)}`
    return `${command.op}${n(command.x)} ${n(command.y)}`
  }).join(' ')
}
