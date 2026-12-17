import type { NativeSystem } from './native-layout-model.js'
import type { TextMeasurer } from './native-measure.js'
import { nativeSvgPieces, unionNativeInk, type NativeInk } from './native-ink.js'
import { NativeMusicPainter } from './native-music.js'
import { nativeRibbonRange } from './native-curve.js'

type Extent = { top: number; bottom: number }
export type NativeCoreProfile = NativeInk & { range?: (left: number, right: number) => Extent | undefined }
const coreBoxes=new WeakMap<NativeInk[],NativeInk>()
export function nativeCoreInkBox(pieces:NativeInk[]) {
  let box=coreBoxes.get(pieces)
  if(!box){box=unionNativeInk(pieces);coreBoxes.set(pieces,box)}
  return box
}

/** Cells partition musical space, rather than weighting by note count or ink
 * density. Split at attachment edges so a small symbol cannot claim a full
 * cell. Overlapping symbols contribute the outer envelope, never a sum.
 * Curves supply exact local interval bounds instead of their full-row peak. */
export function weightedNativeCore(cells: readonly NativeInk[], profiles: readonly NativeCoreProfile[] = []): Extent | undefined {
  let width = 0, upper = 0, lower = 0
  const peers: NativeCoreProfile[] = []
  const edges: number[] = []
  for (const cell of cells) {
    if (cell.right <= cell.left) continue
    peers.length = 0
    for (const profile of profiles) if (profile.right > cell.left && profile.left < cell.right) peers.push(profile)
    if(!peers.length) {
      const span=cell.right-cell.left
      upper+=Math.min(0,cell.top)*span;lower+=Math.max(0,cell.bottom)*span;width+=span
      continue
    }
    edges.length = 0
    // Set canonicalized negative zero before sorting the old edge list.
    edges.push(cell.left + 0, cell.right + 0)
    for (const peer of peers) edges.push(Math.max(cell.left, peer.left) + 0, Math.min(cell.right, peer.right) + 0)
    edges.sort((a, b) => a - b)
    for (let i = 1; i < edges.length; i++) {
      const left = edges[i - 1]!, right = edges[i]!, span = right - left
      if (right === left) continue
      let top = Math.min(0, cell.top), bottom = Math.max(0, cell.bottom)
      for (const peer of peers) {
        if (!(peer.right > left && peer.left < right)) continue
        const extent = peer.range ? peer.range(left, right) : peer
        if (!extent) continue
        top = Math.min(top, extent.top); bottom = Math.max(bottom, extent.bottom)
      }
      upper += top * span
      lower += bottom * span
      width += span
    }
  }
  return width > 0 ? { top: upper / width, bottom: lower / width } : undefined
}

/** Average each lane independently, then translate into system coordinates.
 * Lyrics and annotations belong to the separate painted-ink collision
 * constraints and never enlarge the musical core. */
export function nativeSystemCore(system: NativeSystem, measurer: TextMeasurer): Extent | undefined {
  const painter = new NativeMusicPainter(measurer), cores: Extent[] = []
  for (const lane of system.lanes) {
    const columns:{x:number;ink:NativeInk}[]=[]
    for(const measure of system.measures)for(const column of measure.columns) {
      let found = false
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
      for(const g of column.glyphs)if(g.lane===lane.id) {
        found = true
        const cached=g.coreInk
        const box=cached ? nativeCoreInkBox(g.coreInk!) : unionNativeInk(painter.musicPieces({...g,y:0},undefined,true))
        const offset=cached && g.coreInk!.length ? g.x : 0
        left=Math.min(left,box.left+offset);right=Math.max(right,box.right+offset)
        top=Math.min(top,box.top);bottom=Math.max(bottom,box.bottom)
      }
      if(found)columns.push({x:column.x,ink:{left,right,top,bottom}})
    }
    const cells = columns.map((column, index) => ({ ...column.ink,
      left: index ? (columns[index - 1]!.x + column.x) / 2 : column.ink.left,
      right: index + 1 < columns.length ? (column.x + columns[index + 1]!.x) / 2 : column.ink.right,
    }))
    const profiles: NativeCoreProfile[] = []
    for (const [relation, placed] of system.relationLayout ?? []) {
      if (relation.first.lane !== lane.id || !['tie', 'slur', 'tuplet'].includes(relation.kind)) continue
      if (placed.arc) {
        const arc = placed.arc
        profiles.push({ ...placed.ink, range: (left, right) => nativeRibbonRange(arc, left, right) })
      } else profiles.push(...(placed.pieces ? placed.pieces : nativeSvgPieces(placed.svg, measurer)))
    }
    const core = weightedNativeCore(cells, profiles)
    if (!core) continue
    cores.push({ top: core.top + lane.y, bottom: core.bottom + lane.y })
  }
  return cores.length ? { top: Math.min(...cores.map(c => c.top)), bottom: Math.max(...cores.map(c => c.bottom)) } : undefined
}
