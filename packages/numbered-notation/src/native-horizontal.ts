import { scoreLayoutConfig } from './score-layout-config.js'
import { scoreVisualDensity } from './layout/reading-density.js'
import { measureScoreRhythmicIntervals } from './layout/rhythmic-spacing.js'
import { measureComfortWidth } from './layout/comfort-width.js'
import { scoreHorizontalComfort, scoreRhythmicWeight, scoreRhythmicGapWeight, scoreBarlineGap } from './layout/policy.js'
import { nativeStyle, nativeVoicePrefixWidth } from './native-style.js'
import { prepareScoreStretch, inheritScoreStretchWidth } from './layout/stretch-spacing.js'
import { inheritedScoreEndingWidth } from './layout/last-line-width.js'
import type { NativeColumn, NativeControl, NativeGlyph, NativeMeasure } from './native-model.js'
import { nativeBeamCount } from './native-note-metrics.js'
import { applyScorePairGap, cacheScoreMinimumSpacing, scoreSpacingStretch, solveScoreMinimumSpacing, type SpacingCell } from './layout/spacing.js'

/** Bar geometry uses the same music size and proportional strokes as the reference. */
function createBarMetrics(kind: string) {
  const size = nativeStyle.music * 1.25, thin = nativeStyle.music / 12, thick = thin * 2.5, gap = thin * 1.8, radius = thin * 0.8
  const leftDots = kind === 'rptend' || kind === 'rptboth', rightDots = kind === 'rptstart' || kind === 'rptboth'
  const widths = kind === 'rptboth' ? [thin, thick, thin] : kind === 'dbl' ? [thin, thin] : kind === 'end' || leftDots ? [thin, thick] : rightDots ? [thick, thin] : [thin]
  const prefix = leftDots ? radius * (kind === 'rptboth' ? 2 : 3) + gap : 0
  const bars = widths.map((width, index) => ({ x: prefix + widths.slice(0, index).reduce((sum, value) => sum + value + gap, 0), width }))
  let width = bars.at(-1)!.x + bars.at(-1)!.width
  const dots = leftDots ? [radius] : []
  if (rightDots) { dots.push(width + gap + radius); width += gap + radius * 2 }
  const anchor = leftDots || rightDots ? bars[0]!.x + bars[0]!.width / 2 : width / 2
  return { size, width, anchor, bars, dots, radius }
}
const barMetrics = new Map<string, ReturnType<typeof createBarMetrics>>()
/** Immutable geometry for the six bar forms; independent of fonts and scores. */
export function nativeBarMetrics(kind: string | undefined) {
  const key = kind && ['rptboth', 'dbl', 'end', 'rptend', 'rptstart'].includes(kind) ? kind : 'single'
  let metrics = barMetrics.get(key)
  if (!metrics) { metrics = createBarMetrics(key); barMetrics.set(key, metrics) }
  return metrics
}

type HorizontalItem = { duration?: number; projectingInk?: boolean; measure: NativeMeasure; navigationMeasure?: NativeMeasure; column?: NativeColumn; controlColumn?: NativeColumn; controls?: NativeControl[]; boundary?: boolean; opening?: boolean; prefix?: boolean; left: number; right: number; cells: SpacingCell[]; fixedAfter?: number }
type HorizontalOptions = { width?: number; minimumNoteGap?: number; minimumNoteGapFloor?: number; minimumLyricGap?: number; equalMeasures?: boolean }
const zeroDurationGap = (options: HorizontalOptions) => (options.minimumNoteGap ?? nativeStyle.minimumNoteGap) * nativeStyle.zeroDurationGapRatio
// A sustain dash keeps its musical duration and identity, but spaces as an eighth.
const spacingDuration = (glyph?: NativeGlyph) => glyph?.multiRest ? 1 : glyph?.sustain ? .5 : glyph?.beats
const horizontalContexts=new WeakMap<HorizontalOptions,WeakMap<NativeMeasure[],HorizontalItem[]>>()
type ColumnBinding = { measure: number; column: number }
type ControlBinding = ColumnBinding & { glyph: number; control: number }
type ItemBinding = { measure: number; navigationMeasure?: number; column?: ColumnBinding; controlColumn?: ColumnBinding; controls?: ControlBinding[] }
type HorizontalTemplate = { measures: NativeMeasure[]; items: HorizontalItem[]; bindings?: ItemBinding[] }
export type NativeHorizontalTemplates = Map<string, HorizontalTemplate>
const horizontalTemplates=new WeakMap<HorizontalOptions,NativeHorizontalTemplates>()
const horizontalSolutions=new WeakMap<HorizontalItem[],Map<number | string | undefined,ReturnType<typeof solveScoreMinimumSpacing>>>()
type RowPositions = { positions: number[]; pressurePositions?: number[] }
const equalPositions=new WeakMap<HorizontalItem[],Map<number,RowPositions>>()
const equalSlices=new WeakMap<HorizontalItem[],HorizontalItem[][]>()
/** Opt-in for one immutable projection/trial. Placing x/y does not change the
 * constraint chain; another trial receives another context and fresh objects. */
export function cacheNativeHorizontal(options:HorizontalOptions,templates?:NativeHorizontalTemplates){
  horizontalContexts.set(options,new WeakMap())
  if(templates)horizontalTemplates.set(options,templates)
}
const solveScoreSpacing:typeof solveScoreMinimumSpacing=(columns,width,justify,edges)=>{
  const cache=horizontalSolutions.get(columns as HorizontalItem[])
  if(!cache)return solveScoreMinimumSpacing(columns,width,justify,edges)
  const key = edges === undefined && (width === undefined ? justify === undefined : justify === true)
    ? width : `${width}:${justify}:${JSON.stringify(edges)}`
  let solution=cache.get(key)
  if(!solution){solution=solveScoreMinimumSpacing(columns,width,justify,edges);cache.set(key,solution)}
  return solution
}

/** A repeat opening supplies the shared boundary; a wrap restores both ends. */
export function nativeMeasureBars(measures: NativeMeasure[], index: number) {
  const measure = measures[index]!, previous = measures[index - 1], next = measures[index + 1]
  const joinsPrevious = previous?.lastFragment && !previous.breakAfter && !measure.breakBefore && previous.part === measure.part
  const joinsNext = measure.lastFragment && next && !measure.breakAfter && !next.breakBefore && next.part === measure.part
  const closesRepeat = (kind: string | undefined) => kind === 'rptend' || kind === 'rptboth'
  const opening = !measure.continuation && (measure.source.left === 'rptstart' || previous?.part === measure.part && previous.source.right === 'rptboth')
    && !(joinsPrevious && closesRepeat(previous.source.right))
  let closing = measure.lastFragment ? measure.source.right ?? 'single' : undefined
  if (closing === 'rptboth') closing = joinsNext ? 'rptboth' : 'rptend'
  if (joinsNext && next.source.left === 'rptstart') {
    if (closesRepeat(closing)) closing = 'rptboth'
    else if ((closing === 'single' || closing === 'dbl') && !(measure.source.repeatCount && measure.source.repeatCount > 2)) closing = undefined
  }
  return { opening, closing }
}
const minimumCell = (lane: string, left: number, right: number, duration: number, alpha: number, gapScale: number): SpacingCell => {
  const durationScale = scoreRhythmicWeight(duration > 0 ? duration : 1)
  // Rhythm determines stretch weights; extra hard reservations earn stretch credit.
  // Zero-time controls have a neutral weight, as do quarter-clearance bars.
  const stretch = duration > 0 ? durationScale : 1
  return { lane, left, right, before: durationScale * alpha * gapScale, after: durationScale * alpha * gapScale,
    beforeStretch: stretch, afterStretch: stretch,
  }
}

// A row inside an already measured passage has the same internal springs.
// Reopen only its two exterior edges and the first lyric in each verse.
// Keep context-sensitive barlines and parallel voices on the general path.
type Passage = { items: HorizontalItem[]; start: number; end: number }
const passages = new WeakMap<NativeHorizontalTemplates, Map<string, Passage>>()
function indexPassage(templates: NativeHorizontalTemplates, items: HorizontalItem[]) {
  const lane = items[0]?.cells[0]?.lane
  if (!lane || lane === 'bass' || items.some(item => item.cells[0]?.lane !== lane ||
    item.cells.some((cell, i) => i && !cell.sparse) || item.measure.continuation || !item.measure.lastFragment)) return
  let ranges = passages.get(templates)
  if (!ranges) passages.set(templates, ranges = new Map())
  for (let start = 0; start < items.length;) {
    const measure = items[start]!.measure
    let end = start + 1
    while (items[end]?.measure === measure) end++
    ranges.set(measure.id, { items, start, end })
    start = end
  }
}

function passageRow(templates: NativeHorizontalTemplates, measures: NativeMeasure[]): HorizontalTemplate | undefined {
  const ranges = passages.get(templates)
  if (!ranges || !measures.length) return
  const first = ranges.get(measures[0]!.id)
  if (!first || measures[0]!.source.left === 'rptstart') return
  const glyph = first.items[first.start]!.column?.glyphs[0]
  if (!glyph || glyph.multiRest) return
  let end = first.start
  const owners: NativeMeasure[] = []
  for (const measure of measures) {
    const range = ranges.get(measure.id)
    if (!range || range.items !== first.items || range.start !== end) return
    owners.push(first.items[end]!.measure)
    end = range.end
  }
  const last = first.items[end - 1]!
  if (!last.boundary || last.opening || last.measure.source.right === 'rptboth' ||
    first.items[end]?.measure.source.left === 'rptstart' || last.fixedAfter !== undefined) return
  const items = first.items.slice(first.start, end)
  const head = items[0]!, duration = spacingDuration(glyph) ?? 0
  const music = glyph.musicLeft ?? glyph.left
  const left = (glyph.parenthesisLeft ? Math.max(music, glyph.inkLeft ?? 0) : music) + (glyph.parenthesisLeft ?? 0)
  const cells = head.cells.slice()
  cells[0] = { ...cells[0]!, left: Math.max(left, glyph.arcEntry ?? -Infinity), stretchLeft: music,
    placeholderLeft: music, beforeStretch: duration > 0 ? scoreRhythmicWeight(duration) : 1 }
  items[0] = { ...head, cells }
  items[items.length - 1] = { ...last, cells: [{ ...last.cells[0]!, right: last.right, stretchRight: last.right, afterStretch: 1 }] }
  const seen = new Set<string>()
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    for (let j = 1; j < item.cells.length; j++) {
      const lyric = item.cells[j]!
      if (seen.has(lyric.lane)) continue
      seen.add(lyric.lane)
      if (!lyric.before) continue
      if (items[i] === item) items[i] = { ...item, cells: item.cells.slice() }
      items[i]!.cells[j] = { ...lyric, before: 0 }
    }
  }
  return { items, measures: owners }
}

function cacheConstraints(items: HorizontalItem[]) {
  horizontalSolutions.set(items, new Map())
  equalPositions.set(items, new Map())
  equalSlices.set(items, [])
  cacheScoreMinimumSpacing(items)
}

/** Build one shared horizontal constraint chain, including zero-time bars. */
function itemsFor(measures: NativeMeasure[], options: HorizontalOptions, surrounding = measures, readOnly = false): HorizontalItem[] {
  const cache=surrounding===measures ? horizontalContexts.get(options) : undefined
  const cached=cache?.get(measures)
  if(cached)return cached
  // The immutable constraint cells depend on music and the spacing floor, not on
  // page width. Rebind only the placement targets for this private projection.
  const templates=cache && measures.every(measure=>!measure.continuation && measure.lastFragment) ? horizontalTemplates.get(options) : undefined
  const templateKey=templates ? measures.map(measure=>measure.id).join(':') : undefined
  let template = templateKey === undefined ? undefined : templates?.get(templateKey)
  if (!template && templates && templateKey && readOnly) {
    template = passageRow(templates, measures)
    if (template) {
      templates.set(templateKey, template)
      cacheConstraints(template.items)
    }
  }
  if(template && readOnly)return template.items
  if(template) {
    if(!template.bindings) {
      const measureMap=new Map(template.measures.map((measure,index)=>[measure,index]))
      const columnMap=new Map<NativeColumn,ColumnBinding>(),controlMap=new Map<NativeControl,ControlBinding>()
      template.measures.forEach((measure,index)=>measure.columns.forEach((column,at)=>{
        columnMap.set(column,{measure:index,column:at})
        column.glyphs.forEach((glyph,i)=>glyph.controls.forEach((control,j)=>controlMap.set(control,{measure:index,column:at,glyph:i,control:j})))
      }))
      template.bindings=template.items.map(item=>({measure:measureMap.get(item.measure)!,
        navigationMeasure:item.navigationMeasure && measureMap.get(item.navigationMeasure),
        column:item.column && columnMap.get(item.column),controlColumn:item.controlColumn && columnMap.get(item.controlColumn),
        controls:item.controls?.map(control=>controlMap.get(control)!)}))
    }
    const columnFor=(binding:ColumnBinding|undefined)=>binding && measures[binding.measure]!.columns[binding.column]
    const items=template.items.map((item,index)=>{
      const binding=template.bindings![index]!
      return {measure:measures[binding.measure]!,
        navigationMeasure:binding.navigationMeasure===undefined ? undefined : measures[binding.navigationMeasure],
        column:columnFor(binding.column),controlColumn:columnFor(binding.controlColumn),
        controls:binding.controls?.map(control=>measures[control.measure]!.columns[control.column]!.glyphs[control.glyph]!.controls[control.control]!),
        duration:item.duration,projectingInk:item.projectingInk,boundary:item.boundary,opening:item.opening,prefix:item.prefix,left:item.left,right:item.right,cells:item.cells,fixedAfter:item.fixedAfter}
    })
    cache!.set(measures,items)
    horizontalSolutions.set(items,horizontalSolutions.get(template.items)!)
    equalPositions.set(items,equalPositions.get(template.items)!)
    equalSlices.set(items,equalSlices.get(template.items)!)
    return items
  }
  const scale = (options.minimumNoteGap ?? nativeStyle.minimumNoteGap) / (nativeStyle.music * .5)
  const items: HorizontalItem[] = []
  const laneSet = new Set<string>()
  for (const measure of measures) for (const column of measure.columns) for (const glyph of column.glyphs) laneSet.add(glyph.lane)
  const lanes = [...laneSet]
  if (measures[0] && lanes.includes('bass')) {
    const prefix = nativeVoicePrefixWidth()
    items.push({ measure: measures[0], prefix: true, left: 0, right: prefix,
      cells: lanes.map(lane => minimumCell(lane, 0, prefix, 0, 0.45, scale)) })
  }
  const bar = (measure: NativeMeasure, kind: string | undefined, opening = false) => {
    const geometry = nativeBarMetrics(kind)
    const index = surrounding.indexOf(measure), previous = surrounding[index - 1]
    // Exit text stays before the shared repeat boundary, owned by its source measure.
    const navigationMeasure = opening
      ? previous && nativeMeasureBars(surrounding, index - 1).closing === undefined ? previous : undefined
      : measure
    const marks = navigationMeasure?.navigation ?? []
    const prefix = marks.reduce((sum, mark, index) => sum + mark.width
      + (index + 1 === marks.length ? scoreBarlineGap() : zeroDurationGap(options)), 0)
    const laneSet = new Set<string>()
    for (const column of measure.columns) for (const glyph of column.glyphs) laneSet.add(glyph.lane)
    const lanes = [...laneSet]
    items.push({ measure, navigationMeasure, opening, boundary: true, left: geometry.anchor + prefix, right: geometry.width - geometry.anchor,
      // A bar has no musical duration; only its clearance matches a quarter note.
      cells: lanes.map(lane => minimumCell(lane, geometry.anchor + prefix, geometry.width - geometry.anchor, 1, (nativeStyle.music * .25), scale)) })
  }
  for (const measure of measures) {
    const marks = nativeMeasureBars(surrounding, surrounding.indexOf(measure))
    const firstColumn = measure.columns[0]
    const controls = (column: NativeColumn, members: { control: NativeControl; lane: string }[]) => {
      if (!members.length) return
      // Inline controls share the zero-duration clearance and stretch weight.
      const cells = members.map(({ control, lane }) => minimumCell(lane, control.anchor, control.width - control.anchor,
        control.kind === 'segno' || control.kind === 'coda' ? 1 : 0, (nativeStyle.music * .25), scale))
      items.push({ measure, controlColumn: column, controls: members.map(member => member.control), left: Math.max(...cells.map(cell => cell.left)), right: Math.max(...cells.map(cell => cell.right)), cells })
    }
    // A section heading introduces the repeat, rather than belonging inside it.
    // Its exterior clearance must be measured in the same order as it is painted.
    if (firstColumn?.glyphs.some(glyph => glyph.controls.some(control => control.kind === 'section')))
      controls(firstColumn, firstColumn.glyphs.flatMap(glyph => glyph.controls.filter(control => control.kind === 'section').map(control => ({control, lane: glyph.lane}))))
    if (marks.opening) bar(measure, 'rptstart', true)
    for (const column of measure.columns) {
      if (column.glyphs.some(glyph => glyph.controls.length)) {
      const membersByLane = column.glyphs.map(glyph => ({ lane: glyph.lane, controls: glyph.controls.filter(control => column !== firstColumn || control.kind !== 'section') }))
      for (let index = 0; index < Math.max(...membersByLane.map(member => member.controls.length)); index++) {
        controls(column, membersByLane.flatMap(member => member.controls[index] ? [{control: member.controls[index]!, lane: member.lane}] : []))
      }
      }
      const cells = column.glyphs.map(glyph => minimumCell(glyph.lane, glyph.musicLeft ?? glyph.left,
        glyph.musicRight ?? glyph.right, spacingDuration(glyph)!, nativeStyle.music * .25, scale))
      const glyph = column.glyphs.length === 1 ? column.glyphs[0] : undefined
      const duration = glyph && !glyph.sustain && !glyph.multiRest ? glyph.beats : undefined
      const projectingInk = column.glyphs.some(note => !note.sustain && note.pitches.some(pitch => Boolean(pitch.accidental)))
      items.push({ measure, column, duration, projectingInk, left: Math.max(...cells.map(cell => cell.left)), right: Math.max(...cells.map(cell => cell.right)), cells })
    }
    // A split measure has no visible closing bar until its final fragment.
    if (marks.closing !== undefined) bar(measure, marks.closing)
  }
  // Adjacency belongs to a voice. Finer notes or controls in another voice
  // do not interrupt its beam or sustain; its own controls and bars still do.
  const previousByLane = new Map<string, { item: HorizontalItem; cell: SpacingCell }>()
  for (const item of items) for (const cell of item.cells) {
    const previous = previousByLane.get(cell.lane)
    const left = previous?.item.column?.glyphs.find(glyph => glyph.lane === cell.lane)
    const right = item.column?.glyphs.find(glyph => glyph.lane === cell.lane)
    // A displayed sustain dash continues the preceding sound, including a
    // fractional tied head. Dash springs use eighth-note spacing durations.
    // The measure identity and intervening control items keep bars/settings out.
    const sustain = left && right?.sustain && !right.controls.length
      && Math.abs(left.time + left.beats - right.time) < 1e-7
    if (previous) {
      const grouped = previous.item.measure === item.measure && left && right
        && (sustain || nativeBeamCount(left, right))
      const weight = previous.item.boundary || item.boundary || previous.item.controls || item.controls ? nativeStyle.zeroDurationGapRatio
        : scoreRhythmicGapWeight(spacingDuration(left), spacingDuration(right),
          grouped ? nativeStyle.groupSpacingRatio : 1, .5)
      const boundary = previous.item.boundary || item.boundary
      // Navigation text is inside the closing boundary's reserved prefix.
      // Its note-facing clearance retains the control rule; only the actual
      // final text-to-bar clearance uses the constant structural gap.
      const barFacing = previous.item.boundary || item.boundary && !item.navigationMeasure?.navigation?.length
      const parenthesisFacing = Boolean(left?.parenthesisRight || right?.parenthesisLeft)
      const navigationFacing = previous.item.controls?.some(control => control.kind === 'segno' || control.kind === 'coda')
      const halfGap = (barFacing || parenthesisFacing || navigationFacing ? scoreBarlineGap() : (options.minimumNoteGap ?? nativeStyle.minimumNoteGap) * weight) / 2
      previous.cell.after = halfGap; cell.before = halfGap
      const stretch = boundary || parenthesisFacing || navigationFacing ? 0 : weight
      previous.cell.afterStretch = stretch; cell.beforeStretch = stretch
    }
    previousByLane.set(cell.lane, { item, cell })
  }
  // Hard ink reservations and natural spring clearances are measured separately.
  // Exterior ink stays flush with the line.
  for (const [index, item] of items.entries()) for (const cell of item.cells) {
    const glyph = item.column?.glyphs.find(glyph => glyph.lane === cell.lane)
    const floor = glyph ? (options.minimumNoteGapFloor ?? 0) / 2 : 0
    cell.before = Math.max(cell.before, floor); cell.after = Math.max(cell.after, floor)
    const left = index === 0 ? 0 : Math.max(cell.before, floor)
    const right = index === items.length - 1 ? 0 : Math.max(cell.after, floor)
    cell.left += left; cell.right += right; cell.before = cell.after = 0
    cell.stretchLeft = cell.left; cell.stretchRight = cell.right
    // Note clearance and lyric ink share physical space; do not add both widths.
    if (glyph) {
      // An absent voice gets music-only minimum clearance. Lyrics and
      // parentheses belong to their real voice, not its neighbours' blanks.
      cell.placeholderLeft = cell.left; cell.placeholderRight = cell.right
      const insets = { left: glyph.parenthesisLeft ?? 0, right: glyph.parenthesisRight ?? 0 }
      // Parentheses enclose the painted host, including beam stroke caps.
      // Reserve that same extent at the actual passage endpoints.
      if (insets?.left) cell.left = Math.max(cell.left, (glyph.inkLeft ?? 0) + left)
      if (insets?.right) cell.right = Math.max(cell.right, (glyph.inkRight ?? 0) + right)
      cell.left += insets?.left ?? 0; cell.right += insets?.right ?? 0
      if (glyph.arcEntry) {
        cell.left = Math.max(cell.left, glyph.arcEntry)
        item.left = Math.max(item.left, glyph.arcEntry)
      }
    }
  }
  // Lyrics collide with other lyrics in the same visual tier, independently
  // of bars, rests and controls in the music above them. Empty slots add no ink.
  for (const item of items) for (const glyph of item.column?.glyphs ?? []) {
    for (const [tier, ink] of (glyph.lyricTiers ?? []).entries()) {
      if (!ink) continue
      item.cells.push({ lane: `${glyph.lane}:lyric:${tier}`, sparse: true,
        left: ink.left, right: ink.right, before: 0, after: 0, beforeStretch: 0, afterStretch: 0 })
    }
  }
  applyScorePairGap(items, options.minimumLyricGap ?? scoreLayoutConfig.lyrics.minimumGap,
    lane => lane.includes(':lyric:'))
  // Multi-measure rest symbols form compact rigid blocks with adjacent bars.
  // All simultaneous lanes still contribute their physical clearance.
  for (const [index, item] of items.entries()) {
    if (!item.column?.glyphs.some(glyph => glyph.multiRest)) continue
    for (const edge of [index - 1, index]) {
      const left = items[edge], right = items[edge + 1]
      if (!left || !right || !(edge === index - 1 ? left.boundary : right.boundary)) continue
      left.fixedAfter = Math.max(...lanes.map(lane => {
        const a = left.cells.find(cell => cell.lane === lane), b = right.cells.find(cell => cell.lane === lane)
        const padding = right.column?.glyphs.some(glyph => glyph.lane === lane && glyph.multiRest) ? nativeStyle.music * 0.25 : 0
        return (a?.right ?? 0) + (b?.left ?? 0) + padding
      }))
    }
  }
  // Keep opening navigation attached to its entry, including when the row
  // starts with the symbol. A preceding bar also stays attached to Segno.
  for (const [index, item] of items.entries()) {
    const next = items[index + 1]
    if (!next) continue
    const opensNavigation = item.controls?.some(control => control.kind === 'segno' || control.kind === 'coda')
    const barBeforeSegno = item.boundary && next.controls?.some(control => control.kind === 'segno')
    if (!opensNavigation && !barBeforeSegno) continue
    item.fixedAfter = Math.max(...lanes.map(lane => {
      const left = item.cells.find(cell => cell.lane === lane), right = next.cells.find(cell => cell.lane === lane)
      return (left?.right ?? 0) + (right?.left ?? 0)
    }))
  }
  // A key change introduces the following note. Keep its setting prefix and
  // note together instead of letting justification open a gap inside it.
  for (const [index, item] of items.entries()) {
    if (!item.controls?.some(control => control.kind === 'key')) continue
    for (let at = index; at + 1 < items.length; at += 1) {
      const current = items[at]!, next = items[at + 1]!
      if (next.controlColumn !== item.controlColumn && next.column !== item.controlColumn) break
      current.fixedAfter = Math.max(...lanes.map(lane => {
        const left = current.cells.find(cell => cell.lane === lane), right = next.cells.find(cell => cell.lane === lane)
        return (left?.right ?? 0) + (right?.left ?? 0)
      }))
      if (next.column) break
    }
  }
  // Inline section frames keep a rigid clearance to the next visible symbol.
  // Collapse this edge for both minimum-width measurement and justification.
  for (const [index, item] of items.entries()) {
    if (!item.controls?.some(control => control.kind === 'section')) continue
    const next = items[index + 1]
    if (!next) continue
    const left = next.controls ? Math.max(...next.controls.map(control =>
      control.anchor - (control.ink.length ? Math.min(...control.ink.map(ink => ink.left)) : 0)))
      : next.column ? Math.max(...next.column.glyphs.map(glyph =>
        Math.max(glyph.inkLeft ?? 0, glyph.musicLeft ?? glyph.left) + (glyph.parenthesisLeft ?? 0))) : next.left
    item.fixedAfter = item.right + nativeStyle.inlineSectionGap + left
  }
  if (cache) { cache.set(measures, items); cacheConstraints(items) }
  if(templateKey!==undefined)templates!.set(templateKey,{measures,items})
  return items
}

/** Record minimum spans before choosing line breaks. */
export function measureNativeHorizontal(measures: NativeMeasure[], options: HorizontalOptions) {
  // Forced breaks terminate the spring chain. Measuring across them keeps
  // interior minimum margins at the two future exterior edges, and can even
  // let a voice or lyric on another forced row constrain this row's width.
  for (let begin = 0; begin < measures.length;) {
    let end = begin + 1
    while (end < measures.length && !measures[end]!.breakBefore && !measures[end - 1]!.breakAfter) end++
    measureHorizontalGroup(measures.slice(begin, end), options)
    begin = end
  }
}

function measureHorizontalGroup(measures: NativeMeasure[], options: HorizontalOptions) {
  const items = itemsFor(measures, options)
  const templates = horizontalTemplates.get(options)
  if (templates) indexPassage(templates, items)
  const result = solveScoreSpacing(items)
  const natural = result
  type Selection = { item: HorizontalItem; index: number }
  const byMeasure = new Map<NativeMeasure, Selection[]>()
  const byColumn = new Map<NativeColumn, Selection[]>()
  for (const [index, item] of items.entries()) {
    const selection = { item, index }
    // Immutable anchors before row justification, also used by arc profiles.
    for (const glyph of item.column?.glyphs ?? []) glyph.naturalX = natural.positions[index]!
    const selected = byMeasure.get(item.measure)
    if (selected) selected.push(selection)
    else byMeasure.set(item.measure, [selection])
    for (const column of item.controlColumn && item.controlColumn !== item.column ? [item.column, item.controlColumn] : [item.column ?? item.controlColumn]) {
      if (!column) continue
      const owned = byColumn.get(column)
      if (owned) owned.push(selection)
      else byColumn.set(column, [selection])
    }
  }
  for (const measure of measures) {
    const selected = byMeasure.get(measure) ?? []
    const first = selected[0], last = selected.at(-1)
    if (!first || !last) continue
    const left = result.positions[first.index]! - Math.max(...first.item.cells.map(cell => cell.left))
    const right = result.positions[last.index]! + Math.max(...last.item.cells.map(cell => cell.right))
    measure.naturalStart = natural.positions[first.index]! - Math.max(...first.item.cells.map(cell => cell.left))
    measure.naturalEnd = natural.positions[last.index]! + Math.max(...last.item.cells.map(cell => cell.right))
    measure.minimumStart = left; measure.minimumEnd = right; measure.minimum = right - left
    measure.columns.forEach((column, index) => {
      const owned = byColumn.get(column) ?? []
      column.naturalStart = index === 0 ? measure.naturalStart! : Math.min(...owned.map(({ item, index }) => natural.positions[index]! - Math.max(...item.cells.map(cell => cell.left))))
      column.naturalEnd = index === measure.columns.length - 1 ? measure.naturalEnd! : Math.max(...owned.map(({ item, index }) => natural.positions[index]! + Math.max(...item.cells.map(cell => cell.right))))
      column.minimumStart = index === 0 ? measure.minimumStart! : Math.min(...owned.map(({ item, index }) => result.positions[index]! - Math.max(...item.cells.map(cell => cell.left))))
      column.minimumEnd = index === measure.columns.length - 1 ? measure.minimumEnd! : Math.max(...owned.map(({ item, index }) => result.positions[index]! + Math.max(...item.cells.map(cell => cell.right))))
    })
  }
}

/** Keep visible bar anchors fixed while solving each equal cell's interior.
 * Build the complete system first: minimum clearance, parentheses and parallel
 * voices must not be reset at every artificial cell edge. */
function equalMeasureRanges(items: HorizontalItem[]) {
  const ranges: {start:number;end:number;bar?:number}[] = []
  let start = 0, musical = false
  for (const [index, item] of items.entries()) {
    if (musical && item.boundary) {
      ranges.push({start,end:index,bar:index})
      start = index + 1; musical = false
    }
    if (item.column) musical = true
  }
  if (musical) ranges.push({start,end:items.length})
  return ranges
}

function rowPositions(items: HorizontalItem[], options: HorizontalOptions, width: number): RowPositions {
  return options.equalMeasures ? equalMeasurePositions(items, width) : solveScoreSpacing(items, width, true)
}

function equalMeasurePositions(items: HorizontalItem[], width: number): RowPositions {
  const cache = equalPositions.get(items), saved = cache?.get(width)
  if (saved) return saved
  const ranges = equalMeasureRanges(items)
  if (!ranges.length) return solveScoreSpacing(items,width,true)
  const leftOf = (index: number) => Math.max(...items[index]!.cells.map(cell => cell.left))
  const rightOf = (index: number) => Math.max(...items[index]!.cells.map(cell => cell.right))
  const tail = ranges.at(-1)!.bar
  const cellWidth = (width - (tail === undefined ? 0 : rightOf(tail))) / ranges.length
  const positions = Array<number>(items.length).fill(0)
  let pressurePositions: number[] | undefined
  for (const [index, range] of ranges.entries()) {
    const previous = ranges[index-1]?.bar
    const left = index*cellWidth + (previous === undefined ? 0 : rightOf(previous))
    const right = (index+1)*cellWidth - (range.bar === undefined ? 0 : leftOf(range.bar))
    const slice = equalMeasureSlice(items, index, range)
    // With no internal spring, centre the rigid content in the equal cell.
    // Otherwise only the interior stretches; both bar gaps stay fixed.
    const plan = equalMeasureJustification(items, previous, range, slice)
    const solved = solveScoreSpacing(plan.columns,Math.max(1,right-left),true,plan.edges)
    if (solved.pressurePositions) pressurePositions ??= positions.slice()
    solved.positions.forEach((position, offset) => {
      positions[range.start + offset] = left + position
      if (pressurePositions) pressurePositions[range.start + offset] = left + (solved.pressurePositions?.[offset] ?? position)
    })
    if (range.bar !== undefined) {
      positions[range.bar] = (index + 1) * cellWidth
      if (pressurePositions) pressurePositions[range.bar] = positions[range.bar]!
    }
  }
  const solution = { positions, pressurePositions }
  cache?.set(width, solution)
  return solution
}

/** Placement and affine proofs share the exact centring fallback. */
function equalMeasureJustification(items: HorizontalItem[], previous: number | undefined,
  range: { end: number; bar?: number }, slice: HorizontalItem[]): { columns: HorizontalItem[]; edges: { left?: boolean; right?: boolean } } {
  if (solveScoreSpacing(slice).stretchWeight > 0) return { columns: slice, edges: {} }
  const edges = { left: previous === undefined || items[previous]!.fixedAfter === undefined,
    right: range.bar === undefined || items[range.end - 1]?.fixedAfter === undefined }
  const opening = slice.findIndex(item => item.boundary && item.opening)
  if (opening < 0) return { columns: slice, edges }
  // Keep an opening repeat at the cell edge. Put the left centring spring
  // after it, while retaining any rigid connection to a multi-measure rest.
  edges.left = false
  if (!slice[opening + 1] || slice[opening]!.fixedAfter !== undefined) return { columns: slice, edges }
  const columns = slice.map((item, index) => index === opening || index === opening + 1
    ? { ...item, cells: item.cells.map(cell => cell.sparse ? cell
      : { ...cell, ...(index === opening ? { afterStretch: 1 } : { beforeStretch: 1 }) }) } : item)
  return { columns, edges }
}

function equalMeasureSlice(items: HorizontalItem[], index: number, range: {start:number;end:number}) {
  const slices = equalSlices.get(items)
  if (!slices) return items.slice(range.start,range.end)
  let slice = slices[index]
  if (!slice) {
    slice = items.slice(range.start,range.end); slices[index] = slice
    horizontalSolutions.set(slice,new Map());cacheScoreMinimumSpacing(slice)
  }
  return slice
}

const stretchSources = new WeakMap<NativeHorizontalSpacing, HorizontalItem[]>()

export type NativeHorizontalSpacing = {
  minimumWidth: number; stretchWeight: number
  equalCells?: { count: number; tailRight: number }
}

/** Full-width, music-only clearance per rhythmic unit. Does not mutate placement
 * or subtract the reserved minimum; short endings are scored full. */
export function nativeUnitRhythmicGap(measures: NativeMeasure[], options: HorizontalOptions, width: number): number | undefined {
  const items = itemsFor(measures, options, measures, true)
  return nativeRowGap(items, options, width, rhythmicGapIntervals(items).intervals)
}

function nativeRowGap(items: HorizontalItem[], options: HorizontalOptions, width: number, intervals: RhythmicGapIntervals['intervals']) {
  const solutions = horizontalSolutions.get(items)
  let gaps = solutions && rhythmicProbeGaps.get(items)
  const saved = gaps?.get(width)
  if (saved !== undefined) return saved
  // Retain scalar pressure samples for repeated probes. The full coordinate
  // arrays remain cached only at widths that need both ink and pressure.
  const solved = options.equalMeasures ? equalMeasurePositions(items, width)
    : solutions?.get(width) ?? solveScoreMinimumSpacing(items, width, true, { pressureOnly: true })
  const gap = measureScoreRhythmicIntervals(solved.pressurePositions ?? solved.positions, intervals, false).gap
  if (solutions && gap !== undefined) {
    if (!gaps) { gaps = new Map(); rhythmicProbeGaps.set(items, gaps) }
    gaps.set(width, gap)
  }
  return gap
}
const rhythmicProbeGaps = new WeakMap<HorizontalItem[], Map<number, number>>()

export function nativeRhythmicSpacing(measures: NativeMeasure[], options: HorizontalOptions, width: number, knownComfortWidth?: number) {
  const items = itemsFor(measures, options, measures, true)
  const { positions, pressurePositions } = rowPositions(items, options, width)
  const analysis = rhythmicGapIntervals(items)
  const measured = measureScoreRhythmicIntervals(pressurePositions ?? positions, analysis.intervals)
  const anchors: number[] = [], accidentalGaps: number[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!, previous = items[i - 1]
    if (!item.column) continue
    anchors.push(positions[i]!)
    if (previous?.column && previous.measure === item.measure && (previous.projectingInk || item.projectingInk))
      accidentalGaps.push(positions[i]! - positions[i - 1]! - previous.right - item.left)
  }
  const comfortWidth = knownComfortWidth ?? measureComfortWidth(nativeHorizontalSpacing(measures, options).minimumWidth,
    width, measured.gap, scoreHorizontalComfort().reference, target => nativeRowGap(items, options, target, analysis.intervals))
  return { comfortWidth, gap: measured.gap, gaps: measured.gaps, visualDensityCost: scoreVisualDensity(anchors, options.width ?? width, accidentalGaps, measured.gaps) }
}

type RhythmicGapIntervals={weight:number;intervals:{start:number;end:number;left:number;right:number;weight:number}[]}
const rhythmicIntervals=new WeakMap<HorizontalItem[],RhythmicGapIntervals>()
function rhythmicGapIntervals(items:HorizontalItem[]):RhythmicGapIntervals {
  const cached=rhythmicIntervals.get(items)
  if(cached)return cached
  const previous = new Map<string, { index: number; right: number; weight: number }>()
  const intervals:RhythmicGapIntervals['intervals']=[]
  let weight = 0
  for (const [index, item] of items.entries()) for (const cell of item.cells) {
    if (cell.sparse) continue
    if (!item.column && !item.boundary && !item.controls) { previous.delete(cell.lane); continue }
    const glyph = item.column?.glyphs.find(glyph => glyph.lane === cell.lane)
    const left = glyph ? glyph.musicLeft ?? glyph.left : item.left
    const right = glyph ? glyph.musicRight ?? glyph.right : item.right
    const before = previous.get(cell.lane)
    if (before && items[before.index]!.fixedAfter === undefined) {
      const units = (before.weight + (cell.beforeStretch ?? 1)) / 2
      if (units > 0) {
        intervals.push({start:before.index,end:index,left,right:before.right,weight:units})
        weight += units
      }
    }
    previous.set(cell.lane, { index, right, weight: cell.afterStretch ?? 1 })
  }
  const result={intervals,weight}
  if(horizontalSolutions.has(items))rhythmicIntervals.set(items,result)
  return result
}

/** Measure the exact chain used for placement, including rigid groups, voice
 * placeholders, lyrics and visible boundary ink. Shared by row planning and placement. */
export function nativeHorizontalSpacing(measures: NativeMeasure[], options: HorizontalOptions): NativeHorizontalSpacing {
  const items = itemsFor(measures, options, measures, true), solved = solveScoreSpacing(items)
  if (!options.equalMeasures) { stretchSources.set(solved, items); return solved }
  const ranges = equalMeasureRanges(items)
  if (!ranges.length) return solved
  const leftOf = (index: number) => Math.max(...items[index]!.cells.map(cell => cell.left))
  const rightOf = (index: number) => Math.max(...items[index]!.cells.map(cell => cell.right))
  const tail = ranges.at(-1)!.bar, tailRight = tail === undefined ? 0 : rightOf(tail)
  const cellWidths = ranges.map((range, index) => {
    const previous = ranges[index - 1]?.bar
    const outside = (previous === undefined ? 0 : rightOf(previous))
      + (range.bar === undefined ? 0 : leftOf(range.bar))
    const cell = solveScoreSpacing(equalMeasureSlice(items, index, range))
    return outside + cell.minimumWidth
  })
  return { minimumWidth: Math.max(...cellWidths) * ranges.length + tailRight,
    stretchWeight: solved.stretchWeight, equalCells: { count: ranges.length, tailRight } }
}

/** Interior cells of a plain single-voice passage are independent of the
 * chosen row endpoints. Reuse those immutable cells and rebuild only the
 * exterior music reservations; the shared solver still measures every span. */
export function nativeCandidateMinimumWidths(measures: NativeMeasure[], options: HorizontalOptions): ((first: number, last: number) => number) | undefined {
  if (!horizontalContexts.has(options) || !measures.length) return undefined
  // An interior repeat opening changes the shared preceding boundary. Cache
  // each independent side, and keep the ordinary solver for crossing spans.
  const cuts = measures.flatMap((measure, index) => index && measure.source.left === 'rptstart' ? [index] : [])
  if (cuts.length) {
    const starts = [0, ...cuts], ends = [...cuts, measures.length]
    const runs = starts.map((start, index) => ({start, end: ends[index]!,
      minimum: nativeCandidateMinimumWidths(measures.slice(start, ends[index]!), options)}))
    if (!runs.some(run => run.minimum)) return undefined
    const owners = runs.flatMap(run => Array.from({length: run.end - run.start}, () => run))
    return (first, last) => {
      const run = owners[first]!
      return run.minimum && last < run.end ? run.minimum(first - run.start, last - run.start)
        : nativeHorizontalSpacing(measures.slice(first, last + 1), options).minimumWidth
    }
  }
  const lane = measures[0]!.columns[0]?.glyphs[0]?.lane
  if (!lane || lane === 'bass' || measures.some(measure => measure.continuation || !measure.lastFragment
    || measure.navigation?.length || measure.source.right === 'rptboth'
    || !measure.columns.length || measure.columns.some(column => column.glyphs.length !== 1 || column.glyphs.some(glyph =>
      glyph.lane !== lane || glyph.lyrics.size || glyph.multiRest)))) return undefined
  const items = itemsFor(measures, options, measures, true)
  const ranges = measures.map(() => ({ first: -1, last: -1 }))
  const indices = new Map(measures.map((measure, index) => [measure.id, index]))
  items.forEach((item, index) => {
    const range = ranges[indices.get(item.measure.id)!]!
    if (range.first < 0) range.first = index
    range.last = index
  })
  // Every range must end at its real visible bar. Rigid setting prefixes stay
  // inside their measure, so exterior trimming leaves their offsets intact.
  // Suppressed/split bars and other rigid groups retain independent preparation.
  if (ranges.some(range => range.first < 0 || !items[range.last]!.boundary)
    || items.some((item, index) => item.cells.length !== 1 || item.fixedAfter !== undefined && (
      !item.controls?.length || item.controls.some(control => control.kind === 'section')
      || items[index + 1]?.measure !== item.measure
      || items[index + 1]?.controlColumn !== item.controlColumn && items[index + 1]?.column !== item.controlColumn))) return undefined
  const firstItems = ranges.map(range => {
    const item = items[range.first]!, glyph = item.column?.glyphs[0]
    let left = (glyph ? glyph.musicLeft ?? glyph.left : item.left) + 0
    if (glyph?.parenthesisLeft) left = Math.max(left, (glyph.inkLeft ?? 0) + 0)
    if (glyph) left += glyph.parenthesisLeft ?? 0
    return { ...item, cells: [{ ...item.cells[0]!, left }] }
  })
  const lastItems = ranges.map(range => {
    const item = items[range.last]!
    return { ...item, cells: [{ ...item.cells[0]!, right: item.right + 0 }] }
  })
  if (options.equalMeasures) {
    // Equal-cell minima depend only on each interior and its two real bar
    // insets. A row start removes the preceding inset and restores flush ink;
    // its last bar contributes only the separate tail width. Measure both
    // start variants with the exact shared solver, retaining its sum order.
    const cells = equalMeasureRanges(items)
    if (cells.length !== measures.length || cells.some((cell, index) =>
      cell.start !== ranges[index]!.first || cell.bar !== ranges[index]!.last)) return undefined
    const widths = cells.map((cell, index) => {
      const slice = items.slice(cell.start, cell.end)
      const barLeft = items[cell.bar!]!.cells[0]!.left
      const previousRight = index ? items[cells[index - 1]!.bar!]!.cells[0]!.right : 0
      const interior = (previousRight + barLeft) + solveScoreSpacing(slice).minimumWidth
      slice[0] = firstItems[index]!
      const first = (0 + barLeft) + solveScoreSpacing(slice).minimumWidth
      return { interior, first }
    })
    return (first, last) => {
      let maximum = widths[first]!.first
      for (let index = first + 1; index <= last; index++) maximum = Math.max(maximum, widths[index]!.interior)
      return maximum * (last - first + 1) + lastItems[last]!.cells[0]!.right
    }
  }
  return (first, last) => {
    const columns = items.slice(ranges[first]!.first, ranges[last]!.last + 1)
    columns[0] = firstItems[first]!
    columns[columns.length - 1] = lastItems[last]!
    return solveScoreSpacing(columns).minimumWidth
  }
}

/** Width of the inherited-spacing alternative; policy compares exact metrics separately. */
export function nativeInheritedLineWidth(current: NativeHorizontalSpacing, width: number, previous: NativeHorizontalSpacing, previousWidth: number) {
  let inherited: number
  if (current.equalCells && previous.equalCells) {
    const cellWidth = Math.max(0, previousWidth - previous.equalCells.tailRight) / previous.equalCells.count
    inherited = Math.max(current.minimumWidth, cellWidth * current.equalCells.count + current.equalCells.tailRight)
  } else {
    const previousItems = stretchSources.get(previous), currentItems = stretchSources.get(current)
    inherited = inheritScoreStretchWidth(
      { minimumWidth: current.minimumWidth, stretch: currentItems ? scoreSpacingStretch(currentItems) : prepareScoreStretch([current.stretchWeight]) },
      { minimumWidth: previous.minimumWidth, stretch: previousItems ? scoreSpacingStretch(previousItems) : prepareScoreStretch([previous.stretchWeight]) }, previousWidth)
  }
  return inheritedScoreEndingWidth(current.minimumWidth, inherited, width)
}

/** Justify a complete system, then publish event and measure positions. */
export function placeNativeHorizontal(measures: NativeMeasure[], options: HorizontalOptions, x: number, width: number, surrounding = measures): NativeGlyph[] {
  const items = itemsFor(measures, options, surrounding)
  const { positions } = rowPositions(items, options, width)
  for (const measure of measures) { measure.start = Infinity; measure.end = -Infinity }
  const glyphs: NativeGlyph[] = []
  items.forEach((item, index) => {
    const position = x + positions[index]!
    item.measure.start = Math.min(item.measure.start, position - item.left)
    item.measure.end = Math.max(item.measure.end, position + item.right)
    if (item.column) {
      item.column.x = position
      for (const glyph of item.column.glyphs) { glyph.x = position; glyphs.push(glyph) }
    } else if (item.controls) item.controls.forEach(control => { control.x = position - control.anchor })
    else if (item.prefix) return
    else {
      if (item.opening) item.measure.openingBarX = position
      else item.measure.barX = position
      if (item.navigationMeasure) item.navigationMeasure.barX = position
      let cursor = position - item.left
      for (const mark of item.navigationMeasure?.navigation ?? []) { mark.x = cursor; cursor += mark.width + zeroDurationGap(options) }
    }
  })
  return glyphs
}

/** Endpoint-only core bounds require every spring to start stretching at
 * zero force. Credited intervals introduce interior breakpoints, so callers
 * must use their width-independent bound for those rows. */
export function nativeCoreHorizontalIsAffine(measures: NativeMeasure[], options: HorizontalOptions): boolean {
  const items = itemsFor(measures, options, measures, true)
  const affine = (columns: HorizontalItem[], edges?: { left?: boolean; right?: boolean }) => {
    if (columns.some(column => column.projectingInk)) return false
    const plan = solveScoreSpacing(columns, Number.EPSILON, true, edges).stretch
    return Boolean(plan) && plan!.credits.every((credit, index) => credit === 0 || plan!.weights[index] === 0)
  }
  const ranges = options.equalMeasures ? equalMeasureRanges(items) : []
  if (!ranges.length) return affine(items)
  return ranges.every((range, index) => {
    const slice = equalMeasureSlice(items, index, range)
    const plan = equalMeasureJustification(items, ranges[index - 1]?.bar, range, slice)
    return affine(plan.columns, plan.edges)
  })
}

/** Read-only time-column coordinates for fixed-width geometry proofs. */
const coreIndices = new WeakMap<HorizontalItem[], WeakMap<readonly ColumnBinding[], number[]>>()
export function nativeCoreHorizontalCoordinates(measures: NativeMeasure[], options: HorizontalOptions, width: number,
  columns: readonly ColumnBinding[], frame?: { origin: number; start: number; end: number }): number[] | undefined {
  if (measures.some(measure => measure.continuation || !measure.lastFragment)) return undefined
  const items = itemsFor(measures, options, measures, true)
  const { positions } = rowPositions(items, options, width)
  // Template and stencil refer to the same immutable row across widths.
  // Bind the selected lane once. Each width still solves its own positions.
  let bindings = coreIndices.get(items)
  if (!bindings) coreIndices.set(items, bindings = new WeakMap())
  let indices = bindings.get(columns)
  if (!indices) {
    const targets = new Map(measures.map(measure => [measure.id, measure]))
    const byColumn = new Map<NativeColumn, number>()
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      if (!item.column) continue
      const target = targets.get(item.measure.id)!
      const column = target === item.measure ? item.column : target.columns[item.measure.columns.indexOf(item.column)]!
      byColumn.set(column, i)
    }
    indices = columns.map(c => byColumn.get(measures[c.measure]!.columns[c.column]!)!)
    bindings.set(columns, indices)
  }
  if (frame) for (let index = 0; index < items.length; index++) {
    const item = items[index]!, x = frame.origin + positions[index]!
    if (item.measure.id === measures[0]!.id) frame.start = Math.min(frame.start, x - item.left)
    if (item.measure.id === measures[measures.length - 1]!.id) frame.end = Math.max(frame.end, x + item.right)
  }
  return indices.map(index => positions[index]!)
}

/** Bounds need music coordinates only. Reuse the immutable constraint chain
 * without rebinding controls, navigation or bar placement to a cloned row. */
export function placeNativeCoreHorizontal(measures:NativeMeasure[],options:HorizontalOptions,width:number) {
  if(measures.some(measure=>measure.continuation || !measure.lastFragment)) {
    placeNativeHorizontal(measures,options,0,width)
    return
  }
  const items=itemsFor(measures,options,measures,true)
  const { positions } = rowPositions(items, options, width)
  const targets=new Map(measures.map(measure=>[measure.id,measure]))
  for(let index=0;index<items.length;index++) {
    const item=items[index]!
    if(!item.column)continue
    const target=targets.get(item.measure.id)!
    const column=target===item.measure ? item.column : target.columns[item.measure.columns.indexOf(item.column)]!
    column.x=positions[index]!
    for(const glyph of column.glyphs)glyph.x=positions[index]!
  }
}
