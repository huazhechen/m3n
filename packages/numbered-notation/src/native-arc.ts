import { nativeSvgNumber as n } from './native-svg-number.js'
import { nativeStyle } from './native-style.js'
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
  const firstHere = members.includes(relation.first), lastHere = members.includes(relation.last)
  const selected = members.filter(glyph => relation.first.event && relation.last.event && glyph.event
    && relation.first.event.sourceStart <= glyph.event.sourceStart && glyph.event.sourceStart <= relation.last.event.sourceStart)
  const covered = selected.length ? selected : members
  const automaticHeight = (peer: NativeRelation) => {
    const tie = peer.kind === 'tie'
    const ratio = Math.min(1, Math.abs(peer.last.x - peer.first.x) / (tie ? (nativeStyle.music * 3) : (nativeStyle.music * 2.3)))
    return (tie ? (nativeStyle.music * .3) : (nativeStyle.music * .5)) * ratio * (2 - ratio)
  }
  const endpoints = [firstHere ? relation.first : undefined, lastHere ? relation.last : undefined].filter(glyph => glyph !== undefined)
  const port = -Math.max(0, ...(endpoints.length ? endpoints : covered).map(nativeTiePortTop))
  const thickness = nativeStyle.music * (relation.kind === 'tie' ? .07 : 0.09)
  let commands: NativeArcCommand[] = []
  // A continuation begins at the music cell's allocated edge, just as its
  // open right end reaches the system boundary. Glyph side bearings must not
  // indent this edge; the real ink still participates in collision checks.
  const left = firstHere ? relation.first.x : system.arcContinuationLeft ?? Math.min(...members.map(glyph => glyph.x - (glyph.musicLeft ?? glyph.left)))
  const right = lastHere ? relation.last.x : system.measures.at(-1)!.end
  const complete = firstHere && lastHere
  // Scale the rise to this local span. A broken phrase retains its open
  // continuation edge instead of acquiring another note-shaped endpoint.
  const localSpan = Math.max(0, right - left)
  const height = complete ? automaticHeight(relation)
    : relation.kind === 'slur' ? Math.min((nativeStyle.music * .7), (nativeStyle.music * .2) + nativeStyle.music * .09 * Math.sqrt(localSpan / nativeStyle.music))
      : Math.min((nativeStyle.music * .3), (nativeStyle.music * .3) * Math.sqrt(localSpan / (nativeStyle.music * 3)))
  // Complete arcs and ties use tapered bows. Ties have a flatter, thinner profile and
  // never inherit a neighbouring slur's phrase height or a horizontal band.
  const run = localSpan / 4, outer = height * 4 / 3, inner = Math.max(0, height - thickness) * 4 / 3
  commands = [{ op: 'M', x: left, y: port },
    { op: 'C', cx1: left + run, cy1: port - outer, cx2: right - run, cy2: port - outer, x: right, y: port },
    { op: 'C', cx1: right - run, cy1: port - inner, cx2: left + run, cy2: port - inner, x: left, y: port }, { op: 'Z' }]
  if (!complete && relation.kind === 'slur') {
    // Exact halves of the same cubic bow: a real note tapers to a point;
    // the cut at the apex has full ribbon thickness and a horizontal tangent.
    const upper = port - height, lower = upper + thickness
    if (firstHere) commands = [
      { op: 'M', x: left, y: port },
      { op: 'C', cx1: left + localSpan / 4, cy1: port - height * 2 / 3,
        cx2: left + localSpan * 5 / 8, cy2: upper, x: right, y: upper },
      { op: 'L', x: right, y: lower },
      { op: 'C', cx1: left + localSpan * 5 / 8, cy1: lower,
        cx2: left + localSpan / 4, cy2: port - (height - thickness) * 2 / 3, x: left, y: port },
      { op: 'Z' },
    ]
    else if (lastHere) commands = [
      { op: 'M', x: left, y: upper },
      { op: 'C', cx1: left + localSpan * 3 / 8, cy1: upper,
        cx2: left + localSpan * 3 / 4, cy2: port - height * 2 / 3, x: right, y: port },
      { op: 'C', cx1: left + localSpan * 3 / 4, cy1: port - (height - thickness) * 2 / 3,
        cx2: left + localSpan * 3 / 8, cy2: lower, x: left, y: lower },
      { op: 'L', x: left, y: upper }, { op: 'Z' },
    ]
    else {
      // A middle system keeps a gentle bow, with open, horizontal tangents
      // at both margins rather than two new tapered note attachments.
      const bend = height / 4, middle = (left + right) / 2
      commands = [
        { op: 'M', x: left, y: upper + bend },
        { op: 'C', cx1: left + localSpan / 6, cy1: upper + bend,
          cx2: left + localSpan / 3, cy2: upper, x: middle, y: upper },
        { op: 'C', cx1: left + localSpan * 2 / 3, cy1: upper,
          cx2: right - localSpan / 6, cy2: upper + bend, x: right, y: upper + bend },
        { op: 'L', x: right, y: lower + bend },
        { op: 'C', cx1: right - localSpan / 6, cy1: lower + bend,
          cx2: left + localSpan * 2 / 3, cy2: lower, x: middle, y: lower },
        { op: 'C', cx1: left + localSpan / 3, cy1: lower,
          cx2: left + localSpan / 6, cy2: lower + bend, x: left, y: lower + bend },
        { op: 'Z' },
      ]
    }
  }
  // An interior note only needs to clear the ribbon at its actual horizontal
  // footprint. Its height must not become a new endpoint for the whole arc.
  const slicer = prepareNativeArc(commands)
  let lift = 0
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
