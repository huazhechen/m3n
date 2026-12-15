import { scoreLayoutConfig, scoreReadingWindows } from '@m3n/numbered-notation/layout'
import { SCORE_TEXT_FONT } from '@m3n/numbered-notation'
import type { StaffEvent, StaffMeasure } from './staff-document.js'
import { element, setNumericPath, type Ink, type MeasureText, type XmlNode } from './layout-svg.js'
import { staffCommandPath, staffBeamPath, staffLineInk, type StaffNumericPath } from './staff-glyph-primitive.js'
import { ledgerGeometry, staffMusicSize, staffGlyph, staffGlyphMetrics, appendStaffGlyphInk, type StaffGlyph } from './staff-music-font.js'
import { staffMinimumAtSpacing } from './staff-spacing.js'
import type { Signature, PreparedMeasure, StaffPreparation, StaffNoteAnchor, StaffBeam, StaffMeasureLayout } from './staff-measure-model.js'
import { noteGeometry, positionNote, positionBeam, beamStructure, positionStaffMeasure } from './staff-measure-position.js'
import { staffTiePorts } from './staff-tie-ports.js'
import { createStaffPreparation, STAFF_SCALE } from './staff-measure-preparation.js'
import { staffLine, repeatBarOffset, drawStaffBar } from './staff-bar-drawing.js'

export type { PreparedNote, PreparedMeasure, StaffPreparation, StaffNoteAnchor, StaffBeam, StaffStave, StaffMeasureLayout } from './staff-measure-model.js'
export { createStaffPreparation, staffPitchY, STAFF_SCALE } from './staff-measure-preparation.js'
export { positionStaffMeasure, staffMinimumUnpositionedStem } from './staff-measure-position.js'
export { drawStaffBar } from './staff-bar-drawing.js'
export { staffDuration } from './staff-duration.js'
export { staffSpacingWeight, staffSpacingStretch, staffSpacingPositions, staffReadingSpacing, staffRhythmicSpacing, staffMinimumAtSpacing, type StaffMeasureMetrics } from './staff-spacing.js'

const style = scoreLayoutConfig.staff
const engine = style.engine
export function createStaffMeasure(measure: StaffMeasure, first: boolean, hasBass: boolean, measureText: MeasureText, spacing: number, bassY = engine.bassY,
  preparation: StaffPreparation = createStaffPreparation()): StaffMeasureLayout {
  const prepared = preparation.measure(measure, first, hasBass, measureText)
  const entries = prepared.entries.map(lane => lane.map(entry => ({ item: entry.item, notes: entry.notes.map(note => ({
    prepared: note, x: 0, ys: [], headLeft: 0, headRight: 0, direction: note.direction, stemX: 0, stemEnd: 0,
  } as StaffNoteAnchor)) })))
  const flatNotes = prepared.beams.length ? entries.map(lane => lane.flatMap(entry => entry.notes)) : []
  const beams = prepared.beams.map(beam => ({ lane: beam.lane, notes: beam.indices.map(i => flatNotes[beam.lane]![i]!) }))
  for (const beam of beams) for (const note of beam.notes) note.beam = beam
  return { prepared, entries, beams, measureText, placementRevision: 0, staves: [0, ...(hasBass ? [bassY] : [])].map(y => ({ x: 0, y, width: 0, noteStartX: 0 })),
    metrics: prepared.metrics, minimum: staffMinimumAtSpacing(prepared.metrics, spacing), start: prepared.metrics.start, endInset: prepared.metrics.endInset, measure, spacing, joinedRepeat: Boolean(measure.joinsPreviousRepeat && !first) }
}
const placementWorkspaces = new WeakMap<StaffPreparation, WeakMap<PreparedMeasure, StaffMeasureLayout>>()
/** Candidate drawing captures its own coordinates. Anchors are private scratch
 * state used only until a row's relations and attachments have been placed. */
export function borrowStaffMeasure(measure: StaffMeasure, first: boolean, hasBass: boolean, measureText: MeasureText, spacing: number, bassY: number,
  preparation: StaffPreparation): StaffMeasureLayout {
  let workspaces = placementWorkspaces.get(preparation)
  if (!workspaces) { workspaces = new WeakMap(); placementWorkspaces.set(preparation, workspaces) }
  const prepared = preparation.measure(measure, first, hasBass, measureText)
  let model = workspaces.get(prepared)
  if (!model) {
    model = createStaffMeasure(measure, first, hasBass, measureText, spacing, bassY, preparation)
    workspaces.set(prepared, model)
  } else {
    model.spacing = spacing
    model.minimum = staffMinimumAtSpacing(model.metrics, spacing)
    if (hasBass) model.staves[1]!.y = bassY
  }
  return model
}
function drawSignature(signature: Signature, x: number, y: number): XmlNode[] {
  return signature.symbols.map(s => {
    const glyph = staffGlyph(s.glyph, x + s.x, y + s.y, s.size)
    return s.glyph === 'gClef' || s.glyph === 'fClef' ? element('g', { class: 'staff-clef' }, [glyph]) : glyph
  })
}
function supportsNumericNote(note: StaffNoteAnchor): boolean {
  const p = note.prepared
  return !p.signature.width && !p.graces.length && !p.item.event.postfixes.includes('arp')
}
/** One output sink for a complete numeric run; the same note geometry
 * emits painted primitives when the winner is materialized. */
class StaffNoteOutput {
  readonly ink: Ink[] = []
  readonly nodes: XmlNode[] = []
  constructor(readonly numeric: boolean) {}
  glyph(name: StaffGlyph, x: number, y: number, size: number, cls?: string) {
    if (this.numeric) appendStaffGlyphInk(this.ink, name, size, x, y)
    else {
      const node = staffGlyph(name, x, y, size)
      this.nodes.push(cls ? element('g', { class: cls }, [node]) : node)
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, cls: string, note: StaffNoteAnchor) {
    if (this.numeric) this.ink.push(staffLineInk(x1, y1, x2, y2, width / 2))
    else {
      const node = staffLine(x1, y1, x2, y2, width, cls)
      if (note.beam) node.attributes['data-m3n-join'] = `${note.stemX},${note.stemEnd}`
      this.nodes.push(node)
    }
  }
}
function drawNote(note: StaffNoteAnchor, staveY: number, numericOnly = false, output?: StaffNoteOutput): XmlNode[] {
  const p = note.prepared, size = p.size, unit = size / 4, fixed = noteGeometry(p)
  const numeric = output?.numeric ?? (numericOnly && supportsNumericNote(note))
  const drawing = output ?? new StaffNoteOutput(numeric), result = drawing.nodes, ink = drawing.ink
  if (p.signature.width) result.push(element('g', { class: 'inline-signature' }, drawSignature(p.signature, note.x - p.left, staveY)))
  const fullReach = unit * ledgerGeometry.reach
  if (!p.rest) {
    for (const [level, { y, xs }] of fixed.ledgers.entries()) {
      const ledgerLeft = note.ledgerLeft && level < note.ledgerLeft.count ? note.ledgerLeft.reach : fullReach
      const ledgerRight = note.ledgerRight && level < note.ledgerRight.count ? note.ledgerRight.reach : fullReach
      let left = Infinity, right = -Infinity
      for (const x of xs) {
        left = Math.min(left, note.x + x - ledgerLeft)
        right = Math.max(right, note.x + x + fixed.glyph.right + ledgerRight)
      }
      drawing.line(left, staveY + y, right, staveY + y, unit * 2 * ledgerGeometry.halfStroke, 'ledger-line', note)
    }
  }
  for (const head of p.heads) drawing.glyph(p.head, note.x + head.x, staveY + head.y + (p.rest && p.dur === 1 ? -(staffMusicSize() / 4) : 0), size, p.rest ? 'rest-symbol' : 'notehead')
  if (!p.rest && p.dur > 1) {
    const root = p.direction === 1 ? Math.max(...note.ys) - unit * .1 : Math.min(...note.ys) + unit * .1
    drawing.line(note.stemX, root, note.stemX, note.stemEnd, unit * .1, 'stem', note)
    if (p.dur >= 8 && !note.beam) drawing.glyph(`flag${p.dur}${p.direction === 1 ? 'Up' : 'Down'}` as StaffGlyph, note.stemX, note.stemEnd, size)
  }
  const markShift = !p.rest && p.dur > 1 && p.direction === 1
    ? Math.min(0, note.stemEnd - p.attachmentGap - (staveY + Math.min(staffMusicSize(), fixed.top + fixed.glyph.top) - p.attachmentGap)) : 0
  let articulationTop = fixed.top + fixed.glyph.top
  let articulationBottom = fixed.bottom + fixed.glyph.bottom
  for (const s of p.symbols) {
    if (!p.rest && s.glyph.startsWith('artic')) {
      // Beam grouping can reverse a note's initial stem. Choose the side only
      // after that direction is final, always on the head side of the stem.
      const below = note.direction === 1
      const name = s.glyph.replace(/Above$/, below ? 'Below' : 'Above') as StaffGlyph
      const metrics = staffGlyphMetrics(name, s.size ?? size)
      let y = below ? articulationBottom + p.attachmentGap - metrics.top : articulationTop - p.attachmentGap - metrics.bottom
      if (name.startsWith('articStaccato')) {
        const center = y + (metrics.top + metrics.bottom) / 2
        const rule = staffMusicSize() + Math.round((center - staffMusicSize()) / unit) * unit
        const radius = (metrics.bottom - metrics.top) / 2
        // Outside the five staff lines, only painted ledger segments can
        // move the dot. The staff grid alone is not an obstacle.
        const left = s.x + metrics.left, right = s.x + metrics.right
        const paintedRule = rule >= staffMusicSize() && rule <= staffMusicSize() * 2
          || fixed.ledgers.some((ledger, level) => Math.abs(ledger.y - rule) < unit * 1e-7
            && Math.min(...ledger.xs) - (note.ledgerLeft && level < note.ledgerLeft.count ? note.ledgerLeft.reach : fullReach) < right
            && Math.max(...ledger.xs) + fixed.glyph.right + (note.ledgerRight && level < note.ledgerRight.count ? note.ledgerRight.reach : fullReach) > left)
        if (paintedRule && Math.abs(center - rule) < radius + unit * .15)
          y += rule + (below ? unit / 2 : -unit / 2) - center
      }
      drawing.glyph(name, note.x + s.x, staveY + y, s.size ?? size)
      articulationTop = Math.min(articulationTop, y + metrics.top)
      articulationBottom = Math.max(articulationBottom, y + metrics.bottom)
    } else drawing.glyph(s.glyph, note.x + s.x, staveY + s.y +
      (s.glyph.startsWith('accidental') || s.glyph === 'augmentationDot' ? 0 : markShift), s.size ?? size,
      s.glyph.startsWith('accidental') || s.glyph === 'augmentationDot' ? undefined : 'staff-ornament')
  }
  if (numeric) {
    if (output) return result
    const snapshot = { ...note, ys: [...note.ys] }
    return [{ tagName: 'g', attributes: {}, children: [], numericInk: ink,
      renderNodes: () => drawNote(snapshot, staveY) }]
  }
  if (p.item.event.postfixes.includes('arp')) {
    const x = note.x - p.left + p.signature.width + (p.signature.width ? (staffMusicSize() / 4 * 0.6) : 0) + p.graceWidth + (staffMusicSize() / 4 * 0.2)
    const top = Math.min(...note.ys) - (staffMusicSize() / 4 * 0.5), bottom = Math.max(...note.ys) + (staffMusicSize() / 4 * 0.5)
    const step = staffGlyphMetrics('wiggleArpeggiatoUp', (style.music * .7) / STAFF_SCALE).advance, wave: XmlNode[] = []
    for (let y = top; y < bottom; y += step) {
      const glyph = staffGlyph('wiggleArpeggiatoUp', 0, 0, (style.music * .7) / STAFF_SCALE)
      glyph.attributes.transform = `translate(${x} ${y}) rotate(90)`
      wave.push(glyph)
    }
    result.push(element('g', { class: 'arpeg' }, wave))
  }
  const graceGroups = new Map<number, Array<{ anchor: StaffNoteAnchor; slash: boolean }>>()
  for (const child of p.graces) {
    const anchor: StaffNoteAnchor = { prepared: child.note, x: 0, ys: [], headLeft: 0, headRight: 0, direction: 1, stemX: 0, stemEnd: 0 }
    positionNote(anchor, note.x - p.left + p.signature.width + (p.signature.width ? (staffMusicSize() / 4 * 0.6) : 0) + child.x, staveY, false)
    const group = graceGroups.get(child.group) ?? []
    group.push({ anchor, slash: child.slash })
    graceGroups.set(child.group, group)
  }
  for (const group of graceGroups.values()) {
    const beam = group.length > 1 ? { notes: group.map(child => child.anchor), lane: 0 } : undefined
    if (beam) {
      for (const note of beam.notes) note.beam = beam
      positionBeam(beam)
    }
    const children = group.map(({ anchor }) => element('g', { class: 'grace' }, drawNote(anchor, staveY)))
    if (beam) children.push(drawBeam(beam))
    if (group[0]!.slash) {
      const { anchor } = group[0]!, space = anchor.prepared.size / 4
      children.push(staffLine(anchor.stemX - space * .4, anchor.stemEnd + space * 1.5,
        anchor.stemX + space * .7, anchor.stemEnd + space * .5, space * .12, 'grace-slash'))
    }
    result.push(element('g', { class: 'grace-group' }, children))
  }
  return result
}
function drawBeam(beam: StaffBeam, numeric = false): XmlNode {
  const notes = beam.notes, direction = notes[0]!.direction, space = notes[0]!.prepared.size / 4
  const paths: StaffNumericPath[] = []
  for (const { level, start, end } of beamStructure(beam).segments) {
    const a = notes[start]!, b = notes[end]!
    const x1 = a.stemX, offset = direction * (level - 1) * (space * .7)
    const y1 = a.stemEnd + offset
    let x2 = b.stemX, y2 = b.stemEnd + offset
    if (a === b) {
      const neighbor = notes[start + 1] ?? notes[start - 1]!
      x2 = x1 + Math.sign(neighbor.stemX - x1) * Math.min(space, Math.abs(neighbor.stemX - x1) / 2)
      y2 = y1 + (neighbor.stemEnd - a.stemEnd) * (x2 - x1) / (neighbor.stemX - x1)
    }
    paths.push(staffBeamPath(x1, y1, x2, y2, direction * (space * .4)))
  }
  const attributes = { class: 'beam', 'data-m3n-join': notes.map(note => `${note.stemX},${note.stemEnd}`).join(' ') }
  const render = (attrs = attributes) => element('g', attrs, paths.map(primitive => {
    const path = element('path', { fill: '#000', stroke: 'none' })
    setNumericPath(path, primitive)
    return path
  }))
  // Candidate pagination needs the exact existing path boxes. Materialize
  // path nodes and their lazy SVG attributes only when this row is painted.
  if (!numeric) return render()
  const ink = paths.flatMap(path => path.boxes)
  const create = (): XmlNode => {
    const attrs = { ...attributes }
    return { tagName: 'g', attributes: attrs, children: [], numericInk: ink, renderNodes: () => [render(attrs)] }
  }
  return create()
}
function drawTuplet(notes: StaffNoteAnchor[], item: StaffEvent, staveY: number, measureText: MeasureText): XmlNode {
  const pitched = notes.find(n => !n.prepared.rest), below = pitched?.direction === -1
  const first = notes[0]!, last = notes.at(-1)!
  const y = below ? Math.max(staveY + (staffMusicSize() / 4 * 10.5), ...notes.map(n => Math.max(...n.ys, n.stemEnd) + (staffMusicSize() / 4 * 1.8)))
    : Math.min(staveY + (staffMusicSize() / 4 * 2.5), ...notes.map(n => Math.min(...n.ys, n.stemEnd) - (staffMusicSize() / 4 * 1.2)))
  const tuplet = item.event.tuplet!, ratio = tuplet.numbase !== 2 ** Math.floor(Math.log2(tuplet.num))
  const label = ratio ? `${tuplet.num}:${tuplet.numbase}` : String(tuplet.num)
  const bracketed = !first.beam || notes.some(note => !note.beam || note.beam !== first.beam)
  const cx = bracketed ? (first.headLeft + last.headRight) / 2 : (first.stemX + last.stemX) / 2
  const labelInk = measureText(label, style.tupletFontSize / STAFF_SCALE), labelWidth = labelInk.right - labelInk.left
  // SVG anchors center the advance; compensate side bearings to center visible ink.
  const textX = cx + labelInk.width / 2 - (labelInk.left + labelInk.right) / 2
  const children: XmlNode[] = [element('text', { x: String(textX), y: String(y), 'font-size': String(style.tupletFontSize / STAFF_SCALE), 'text-anchor': 'middle', 'font-family': SCORE_TEXT_FONT }, [label])]
  if (bracketed) {
    const lineY = y - (staffMusicSize() / 4 * 0.5), hook = (below ? -1 : 1) * style.tupletHookLength / STAFF_SCALE
    const stroke = style.tupletStroke / STAFF_SCALE, gap = style.attachmentGap / STAFF_SCALE
    children.push(staffLine(first.headLeft, lineY + hook, first.headLeft, lineY, stroke),
      staffLine(first.headLeft, lineY, cx - labelWidth / 2 - gap, lineY, stroke),
      staffLine(cx + labelWidth / 2 + gap, lineY, last.headRight, lineY, stroke),
      staffLine(last.headRight, lineY, last.headRight, lineY + hook, stroke))
  }
  return element('g', { class: 'm3n-tuplet-label', 'data-m3n-below': String(below) }, [element('g', { class: 'tupletNum' }, children)])
}
function staffRules(x: number, y: number, width: number): XmlNode {
  const size = staffMusicSize(), space = size / 4, half = space * .1 / 2
  const ink: Ink[] = []
  for (let i = 0; i < 5; i++) {
    ink.push(staffLineInk(x, y + size + space * i, x + width, y + size + space * i, half))
  }
  return { tagName: 'g', attributes: { class: 'staff-line' }, children: [], numericInk: ink,
    renderNodes: () => Array.from({ length: 5 }, (_, i) => staffLine(x, y + size + space * i, x + width, y + size + space * i, space * .1, 'staff-line')) }
}
function staffEventAttributes(item: StaffEvent): Record<string, string> {
  const attrs: Record<string, string> = { id: item.id, class: item.event.kind }
  if (/-rend\d+$/.test(item.id)) {
    attrs['data-m3n-id'] = item.id.replace(/-rend\d+$/, '')
    attrs['data-m3n-passes'] = /-rend(\d+)$/.exec(item.id)![1]!
  }
  return attrs
}
function retainStaffSourceIds(node: XmlNode, item: StaffEvent) {
  // Nested aliases share the one painted note, so highlighting any written
  // continuation highlights the same head without duplicate ink or DOM IDs.
  // The head ID stays innermost so a click still selects the start of the note.
  for (const source of item.sources?.slice(1).reverse() ?? [])
    node = element('g', staffEventAttributes(source), [node])
  return node
}
/** A numeric music run is an execution record, not a tree of note nodes.
 * Semantic wrappers and painted primitives are created only for output or an
 * explicit geometry filter that actually needs to inspect individual notes. */
class StaffNumericMusicRun {
  private readonly entries: StaffMeasureLayout['entries'][number] = []
  private readonly firstNotes: number[] = []
  private readonly coordinates: number[] = []
  private readonly inkEnds: number[] = []
  private readonly output = new StaffNoteOutput(true)
  private readonly boxes = this.output.ink
  constructor(private readonly y: number) {}
  append(entry: StaffMeasureLayout['entries'][number][number]) {
    // A later placement can shorten or clear either ledger endpoint on the
    // borrowed anchors. Keep the lengths used to measure this run's ink.
    const hasLedgers = entry.notes.some(note => noteGeometry(note.prepared).ledgers.length)
    this.entries.push(hasLedgers ? { ...entry, notes: entry.notes.map(note => ({ ...note })) } : entry)
    this.firstNotes.push(this.inkEnds.length)
    for (const note of entry.notes) {
      drawNote(note, this.y, true, this.output)
      this.coordinates.push(note.x, note.headLeft, note.headRight, note.direction, note.stemX, note.stemEnd)
      this.inkEnds.push(this.boxes.length)
    }
  }
  private music(entry: StaffMeasureLayout['entries'][number][number], i: number, first: number): XmlNode[] {
    const note = entry.notes[i]!, at = (first + i) * 6, p = this.coordinates
    return drawNote({ ...note, x: p[at]!, headLeft: p[at + 1]!, headRight: p[at + 2]!,
      direction: p[at + 3]!, stemX: p[at + 4]!, stemEnd: p[at + 5]!,
      ys: note.prepared.heads.map(head => this.y + head.y) }, this.y)
  }
  private children(paint: boolean): XmlNode[] {
    return this.entries.map((entry, index) => {
      const event = element('g', staffEventAttributes(entry.item)), first = this.firstNotes[index]!
      for (let i = 0; i < entry.notes.length; i++) {
        const start = this.inkEnds[first + i - 1] ?? 0, end = this.inkEnds[first + i]!
        const music = paint ? this.music(entry, i, first) : [{ tagName: 'g', attributes: {}, children: [], numericInk: this.boxes.slice(start, end) } satisfies XmlNode]
        if (entry.item.children) {
          const child = entry.item.children[i]!
          event.children.push(element('g', { id: child.id, class: child.event.kind }, music))
        } else event.children.push(...music)
      }
      return retainStaffSourceIds(event, entry.item)
    })
  }
  node(): XmlNode {
    const node = element('g')
    node.preparedMusicInk = { boxes: this.boxes,
      classes: [...new Set(this.entries.flatMap(({ item }) => [item.event.kind, ...(item.children ?? []).map(child => child.event.kind)]))] }
    node.renderNodes = () => this.children(true)
    node.geometryChildren = () => this.children(false)
    return node
  }
}
/** Audit data stays lazy; candidate nodes share their serializer instead of
 * retaining a fresh drawing-function closure for every rejected measure. */
class StaffMeasureNode implements XmlNode {
  readonly tagName = 'g'
  readonly attributes: Record<string, string>
  readonly children: Array<XmlNode | string> = []
  constructor(id: string, private readonly positions: readonly number[], private readonly prepared: PreparedMeasure) {
    this.attributes = { id, class: 'measure' }
  }
  renderNodes(): XmlNode[] {
    if (this.attributes['data-m3n-reading-ratio'] === undefined) {
      const reading = scoreReadingWindows(this.positions.map((x, index) => ({
        beat: this.prepared.onsets[index]!, x, preferredNext: this.prepared.metrics.columns[index]!.naturalAdvance,
      })))
      this.attributes['data-m3n-reading-ratio'] = String(reading.worstRatio)
      this.attributes['data-m3n-reading-penalty'] = String(reading.penalty)
    }
    return [element('g', this.attributes, this.children)]
  }
}
export function drawStaffMeasure(model: StaffMeasureLayout, width: number, x: number, suppressEndRepeat = false, numericOnly = false, deferMusic?: (paint: () => void) => void): XmlNode {
  const { prepared } = model
  const localPositions = positionStaffMeasure(model, width, x)

  const measureNode = new StaffMeasureNode(model.measure.id, localPositions, prepared)
  const staveSequence = model.staves
  for (let lane = 0; lane < staveSequence.length; lane++) {
    const stave = staveSequence[lane]!
    const staff = element('g', { class: 'staff', 'data-staff': lane ? 'bass' : 'melody' })
    if (numericOnly) staff.children.push(staffRules(x, stave.y, width))
    else for (let i = 0; i < 5; i++) staff.children.push(staffLine(x, stave.y + staffMusicSize() + (staffMusicSize() / 4) * i, x + width, stave.y + staffMusicSize() + (staffMusicSize() / 4) * i, (staffMusicSize() / 4 * 0.1), 'staff-line'))
    const leftBarX = x + (!model.joinedRepeat && model.measure.source.left?.startsWith('rpt') ? repeatBarOffset(prepared.signatures) : 0)
    staff.children.push(drawStaffBar(model.joinedRepeat ? 'rptboth' : model.measure.source.left, leftBarX, stave.y, true), drawStaffBar(suppressEndRepeat ? 'invis' : model.measure.source.right, x + width, stave.y),
      element('g', { class: 'staff-signature', id: `${model.measure.id}-signature-${lane}` }, drawSignature(prepared.signatures[lane]!, x, stave.y)))
    const musicIndex = staff.children.length
    const paintMusic = () => {
      // Lyrics may have been added while a proof-only row was suspended.
      // Original music precedes those mutable children in the final SVG.
      const tail = staff.children.splice(musicIndex)
      let musicRun: StaffNumericMusicRun | undefined
      const flushMusic = () => {
        if (musicRun) {
          staff.children.push(musicRun.node()); musicRun = undefined
        }
      }
      for (const entry of model.entries[lane]!) {
        if (numericOnly && entry.notes.every(supportsNumericNote)) {
          if (!musicRun) {
            musicRun = new StaffNumericMusicRun(stave.y)
          }
          musicRun.append(entry)
          if (entry.item.children && entry.item.event.tuplet) {
            flushMusic()
            staff.children.push(drawTuplet(entry.notes, entry.item, stave.y, model.measureText))
          }
          continue
        }
        flushMusic()
        const event = element('g', staffEventAttributes(entry.item))
        let preparedInk: Ink[] | undefined = numericOnly ? [] : undefined
        const noteSequence = entry.notes
        for (let i = 0; i < noteSequence.length; i++) {
          const note = noteSequence[i]!
          const music = drawNote(note, stave.y, numericOnly)
          if (preparedInk) {
            if (music.every(child => child.numericInk)) for (const child of music) preparedInk.push(...child.numericInk!)
            else preparedInk = undefined
          }
          if (entry.item.children) event.children.push(element('g', { id: entry.item.children[i]!.id, class: entry.item.children[i]!.event.kind }, music))
          else event.children.push(...music)
        }
        if (preparedInk) event.preparedMusicInk = { boxes: preparedInk,
          classes: [entry.item.event.kind, ...(entry.item.children ?? []).map(child => child.event.kind)] }
        staff.children.push(retainStaffSourceIds(event, entry.item))
        if (entry.item.children && entry.item.event.tuplet) staff.children.push(drawTuplet(entry.notes, entry.item, stave.y, model.measureText))
      }
      flushMusic()
      for (const beam of model.beams.filter(beam => beam.lane === lane)) staff.children.push(drawBeam(beam, numericOnly))
      staff.children.push(...tail)
    }
    if (deferMusic) deferMusic(paintMusic)
    else paintMusic()
    measureNode.children.push(staff)
  }
  return measureNode
}
/** Open ties use system boundaries; one ribbon is drawn for each chord member. */
export function drawStaffTie(first: StaffNoteAnchor | undefined, last: StaffNoteAnchor | undefined, left: number, right: number, obstacles: readonly Ink[] = []): XmlNode[] {
  const note = first ?? last!
  const direction = note.direction, count = Math.min(first?.ys.length ?? Infinity, last?.ys.length ?? Infinity)
  const curves: XmlNode[] = []
  for (let i = 0; i < count; i++) {
    const x1 = first ? first.x + staffTiePorts(first.prepared, i, direction).start : left
    const x2 = last ? last.x + staffTiePorts(last.prepared, i, direction).end : right
    const portY = (anchor: StaffNoteAnchor) => anchor.ys[i]! + staffTiePorts(anchor.prepared, i, direction).y - anchor.prepared.heads[i]!.y
    const y1 = portY(first ?? last!), y2 = portY(last ?? first!)
    const space = staffMusicSize() / 4, thickness = space * .23
    let rise = Math.min(space * 1.6, Math.max(space * .6, (x2 - x1) / 6))
    // Keep the note attachments fixed while bending around a crossed
    // key/meter signature. Cubic x is linear in t for these control points.
    for (const obstacle of obstacles) {
      if (obstacle.right <= x1 || obstacle.left >= x2 || x2 <= x1) continue
      const a = Math.max(0, (obstacle.left - x1) / (x2 - x1))
      const b = Math.min(1, (obstacle.right - x1) / (x2 - x1))
      const factor = 3 * Math.min(a * (1 - a), b * (1 - b))
      if (factor <= 0) continue
      const ya = y1 + (y2 - y1) * a * a * (3 - 2 * a), yb = y1 + (y2 - y1) * b * b * (3 - 2 * b)
      const needed = direction < 0 ? Math.max(ya, yb) - obstacle.top + space * .4
        : obstacle.bottom + space * .4 - Math.min(ya, yb)
      rise = Math.max(rise, needed / factor + thickness)
    }
    // Keep the bow's apex clear of staff rules. A short tie with the old
    // .6-space control rise peaks almost exactly on the next staff line.
    const staffTop = note.ys[i]! - note.prepared.heads[i]!.y + staffMusicSize()
    const middle = (y1 + y2) / 2, apex = middle + direction * rise * .75
    const rule = Math.round((apex - staffTop) / space), ruleY = staffTop + rule * space
    if (rule >= 0 && rule <= 4 && Math.abs(apex - ruleY) < space * .25)
      rise = Math.max(rise, (ruleY + direction * space * .25 - middle) / (direction * .75))
    const height = direction * rise, dx = (x2 - x1) / 3
    const path = element('path', { fill: '#000', stroke: 'none' })
    setNumericPath(path, staffCommandPath([{ kind: 0, values: [x1, y1] },
      { kind: 3, values: [x1 + dx, y1 + height, x2 - dx, y2 + height, x2, y2] },
      { kind: 3, values: [x2 - dx, y2 + height - direction * (staffMusicSize() / 4 * 0.23), x1 + dx, y1 + height - direction * (staffMusicSize() / 4 * 0.23), x1, y1] }, { kind: 4, values: [] }]))
    curves.push(path)
  }
  return curves
}

// Read-only recipes shared by exact placement and safe directional proofs.
