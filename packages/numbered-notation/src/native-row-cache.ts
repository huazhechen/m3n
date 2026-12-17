import { nativeHairpinSegments } from './native-hairpin.js'
import { nativeRowIdentity } from './native-line-graph.js'
import type { NativePageTrialCache } from './native-page-trial.js'
import { copyNativeDecoration } from './native-system-labels.js'
import type { NativeGlyph } from './native-model.js'
import type { NativeSystem, NativeRelation } from './native-layout-model.js'
import type { NativeRelationLayout } from './native-relations.js'

const relationKey = (relation: NativeRelation) => `${relation.kind}:${relation.first.id}:${relation.last.id}:${relation.label ?? ''}`
const glyphs = (system: NativeSystem) => system.measures.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
export type NativeRowHorizontal={lanes:NativeSystem['lanes'];measures:{start:number;end:number;barX?:number;openingBarX?:number;
  navigation:(number|undefined)[];columns:{x:number;controls:(number|undefined)[][]}[]}[]}
export function captureNativeRowHorizontal(system:NativeSystem):NativeRowHorizontal {
  return {lanes:system.lanes.map(lane=>({...lane,rows:[...lane.rows]})),measures:system.measures.map(measure=>({
    start:measure.start,end:measure.end,barX:measure.barX,openingBarX:measure.openingBarX,
    navigation:measure.navigation?.map(mark=>mark.x) ?? [],
    columns:measure.columns.map(column=>({x:column.x,controls:column.glyphs.map(glyph=>glyph.controls.map(control=>control.x))}))}))}
}
export function restoreNativeRowHorizontal(system:NativeSystem,snapshot:NativeRowHorizontal) {
  system.lanes=snapshot.lanes.map(lane=>({...lane,rows:[...lane.rows]}))
  system.measures.forEach((measure,index)=>{
    const saved=snapshot.measures[index]!
    measure.start=saved.start;measure.end=saved.end;measure.barX=saved.barX;measure.openingBarX=saved.openingBarX
    measure.navigation?.forEach((mark,index)=>{mark.x=saved.navigation[index]})
    measure.columns.forEach((column,index)=>{
      const placed=saved.columns[index]!;column.x=placed.x
      column.glyphs.forEach((glyph,index)=>{glyph.x=placed.x;glyph.controls.forEach((control,at)=>{control.x=placed.controls[index]![at]})})
    })
  })
}
type PlacedGlyph = Pick<NativeGlyph, 'top' | 'bottom' | 'markLayout' | 'annotationLayout' | 'lyricBaselines' | 'lyricHyphenEnds'>
export type NativeRowSnapshot = {
  lanes: NativeSystem['lanes']; decorations: NativeSystem['decorationLayout']; voltas: NativeSystem['voltas']
  glyphs: Map<string, PlacedGlyph>; relations: Map<string, NativeRelationLayout>
}
/** Snapshots stay in local coordinates. Pagination mutates fresh row/glyph
 * objects only; neither cache hits nor losing plans can move the winner. */
export function captureNativeRow(system: NativeSystem): NativeRowSnapshot {
  return { lanes: system.lanes.map(lane=>({...lane,rows:[...lane.rows]})),
    decorations: system.decorationLayout?.map(copyNativeDecoration), voltas: system.voltas?.map(item=>({...item})),
    glyphs: new Map(glyphs(system).map(glyph=>[glyph.id,{top:glyph.top,bottom:glyph.bottom,
      markLayout:glyph.markLayout?.map(item=>({...item})), annotationLayout:glyph.annotationLayout?.map(item=>({...item})),
      lyricBaselines:glyph.lyricBaselines && new Map(glyph.lyricBaselines), lyricHyphenEnds:glyph.lyricHyphenEnds && new Map(glyph.lyricHyphenEnds)}])),
    relations: new Map([...(system.relationLayout ?? [])].map(([relation,layout])=>[relationKey(relation),layout])) }
}
export function restoreNativeRow(system: NativeSystem, snapshot: NativeRowSnapshot) {
  system.lanes = snapshot.lanes.map(lane=>({...lane,rows:[...lane.rows]}))
  system.decorationLayout = snapshot.decorations?.map(copyNativeDecoration)
  system.voltas = snapshot.voltas?.map(item=>({...item}))
  for(const glyph of glyphs(system)) {
    const state=snapshot.glyphs.get(glyph.id)!
    Object.assign(glyph,state,{markLayout:state.markLayout?.map(item=>({...item})),annotationLayout:state.annotationLayout?.map(item=>({...item})),
      lyricBaselines:state.lyricBaselines && new Map(state.lyricBaselines),lyricHyphenEnds:state.lyricHyphenEnds && new Map(state.lyricHyphenEnds)})
  }
}
export function restoreNativeRowRelations(system: NativeSystem, snapshot: NativeRowSnapshot) {
  system.relationLayout = new Map(system.relations.map(relation=>[relation,snapshot.relations.get(relationKey(relation))!]))
}


/** Cache identity includes exact coordinates and every cross-row dependency.
 * The cache belongs to this width's row trials, independently of pagination. */
export function nativeRowCacheKeys(systems: NativeSystem[], relations: NativeRelation[],
  systemOf: ReadonlyMap<NativeGlyph, number>, rowCache?: NativePageTrialCache,
  known?: readonly (string | undefined)[]): string[] | undefined {
  if (!rowCache) return undefined
  const dependencies=new Map<NativeSystem,number[][]>()
  for(const relation of relations) {
    if(relation.kind==='cresc' || relation.kind==='decres')for(const segment of nativeHairpinSegments(relation,systems)) {
      const values=dependencies.get(segment.system) ?? []
      values.push([segment.left,segment.right,segment.startHalf,segment.endHalf,segment.stroke]);dependencies.set(segment.system,values)
    }
    else if(relation.kind==='tuplet' && systemOf.get(relation.first)!==systemOf.get(relation.last)) {
      for(let index=systemOf.get(relation.first)!;index<=systemOf.get(relation.last)!;index++) {
        const system=systems[index]!,values=dependencies.get(system) ?? []
        values.push([relation.first.x,relation.last.x]);dependencies.set(system,values)
      }
    }
  }
  const relationContexts = new Map<number, Array<[string, string, string]>>()
  if (rowCache.equivalentRows) for (const relation of relations) {
    const first = systemOf.get(relation.first), last = systemOf.get(relation.last)
    if (first === undefined || last === undefined || first === last) continue
    const context: [string, string, string] = [relation.kind, nativeRowIdentity(systems[first]!.measures), nativeRowIdentity(systems[last]!.measures)]
    for (let index = first; index <= last; index++) {
      let contexts = relationContexts.get(index)
      if (!contexts) { contexts = []; relationContexts.set(index, contexts) }
      contexts.push(context)
    }
  }
  let endingPartition: string[] | undefined
  const coordinates: number[] = []
  return systems.map(system => {
    const savedKey = known?.[system.index]
    if (savedKey !== undefined) return savedKey
    const identity = nativeRowIdentity(system.measures)
    if (!rowCache.equivalentRows) return JSON.stringify([
      identity, system.arcContinuationLeft, dependencies.get(system),
      system.measures.map(measure => [measure.start, measure.end, measure.columns.map(column => column.x)]),
    ])
    let coordinateIndex = 0
    coordinates[coordinateIndex++] = system.arcContinuationLeft ?? 0
    for (const dependency of dependencies.get(system) ?? [])
      for (const coordinate of dependency) coordinates[coordinateIndex++] = coordinate
    for (const measure of system.measures) {
      coordinates[coordinateIndex++] = measure.start
      coordinates[coordinateIndex++] = measure.end
      coordinates[coordinateIndex++] = measure.barX ?? Infinity
      coordinates[coordinateIndex++] = measure.openingBarX ?? Infinity
      for (const column of measure.columns) {
        coordinates[coordinateIndex++] = column.x
        for (const glyph of column.glyphs) {
          coordinates[coordinateIndex++] = glyph.x
          coordinates[coordinateIndex++] = glyph.left
          coordinates[coordinateIndex++] = glyph.right
          coordinates[coordinateIndex++] = glyph.top
          coordinates[coordinateIndex++] = glyph.bottom
          coordinates[coordinateIndex++] = glyph.parenthesisGap ?? 0
          for (const control of glyph.controls) coordinates[coordinateIndex++] = control.x ?? Infinity
        }
      }
    }
    coordinates.length = coordinateIndex
    // Retain cross-row relation order and the complete ending partition.
    if (system.volta) endingPartition ??= systems.map(row => nativeRowIdentity(row.measures))
    const context = JSON.stringify([identity, system.volta ? endingPartition : undefined, relationContexts.get(system.index) ?? []])
    const saved = rowCache.equivalentRows.get(context, coordinates)
    if (saved !== undefined) return saved
    const key = `exact-row:${rowCache.nextEquivalentRowId ?? 0}`
    rowCache.nextEquivalentRowId = (rowCache.nextEquivalentRowId ?? 0) + 1
    rowCache.equivalentRows.set(context, coordinates, key)
    return key
  })
}
