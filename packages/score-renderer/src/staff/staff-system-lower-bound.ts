import { scoreInkChannel, scoreLayoutConfig, type ScorePageBlock } from '@m3n/numbered-notation/layout'
import { staffDecorationClasses, staffAttachmentShift, staffAttachmentGap, staffHeadingFrame, staffInlineHeadingInset } from './system-layout.js'
import { STAFF_SCALE } from './line-layout.js'
import { SvgGeometry, findAll, hasClass, nodes, moveInk, overlapsX, union, textContent, inkBottomAlongX, type Ink, type MeasureText, type XmlNode } from './layout-svg.js'

const omitted = [...staffDecorationClasses, 'verse', 'slur', 'tie', 'staff-clef']
const eligible = ['dir', 'harm', 'fing', 'dynam', 'tempo', 'repeatMark', 'octave']
const indexedClasses = [...eligible, 'reh', 'staff-line', 'staff', 'verse', 'staff-clef']
const indexedClassSet = new Set(indexedClasses)

/** Single-staff optimistic geometry. An upper attachment can only move farther
 * up after anchoring to local music, a lower attachment only farther down.
 * Keep separate channels: its opposite edge is not a valid constraint.
 * This does not replace or approximate any geometry used by exact layout. */
export function staffSystemLowerBound(node: XmlNode, measureText: MeasureText, width: number, sectionHeadings: Set<string>, attachmentGap: number, rulesOnly = false, fixedMusic?: Ink[], geometry = new SvgGeometry(node, measureText, true), numeric?: { rules: Ink[]; verses: Map<number, Ink[]> }): ScorePageBlock & { invariantHeightLowerBound: number } {
  const scale = STAFF_SCALE, style = scoreLayoutConfig.staff
  // Index the small proof subset once. Keep each category and the combined
  // attachment list in tree order, including nodes with multiple classes.
  const classes = new Map<string, XmlNode[]>(), attachments: XmlNode[] = []
  findAll(node, child => {
    const raw = child.attributes.class
    if (!raw) return false
    const names = indexedClassSet.has(raw) ? [raw] : /\s/.test(raw) ? indexedClasses.filter(name => hasClass(child, name)) : []
    let attachment = false
    for (const name of names) {
      let members = classes.get(name)
      if (!members) { members = []; classes.set(name, members) }
      members.push(child)
      if (eligible.includes(name)) attachment = true
    }
    if (attachment) attachments.push(child)
    return false
  })
  const byClass = (name: string) => classes.get(name) ?? []
  const staves = byClass('staff')
  const firstMeasure = nodes(node).find(n => hasClass(n, 'measure'))
  const inlineHeading = sectionHeadings.has(firstMeasure?.attributes.id ?? '') ? undefined : byClass('reh')[0]
  const inset = inlineHeading ? staffInlineHeadingInset(inlineHeading, geometry) : 0
  const rules = numeric?.rules ?? byClass('staff-line').flatMap(rule => geometry.pieces(rule))
  // Deferred music painting can supply its exact prepared heads and stems
  // before the remaining beam and relation primitives are available.
  const music = fixedMusic ?? (rulesOnly ? rules : geometry.withoutClasses(node, omitted))
  const staffMusic = fixedMusic ?? (rulesOnly ? rules : staves.flatMap(staff => geometry.withoutClasses(staff, omitted)))
  const core = union(rules.map(p => ({ left: p.left * scale, right: p.right * scale, top: p.top * scale, bottom: p.bottom * scale })))
  // Relax only the proof geometry to cover composition roundoff; final layout
  // still uses the original operations and coordinates. Shrink x intervals so
  // a bound cannot invent a collision at a rounded horizontal edge.
  const epsilon = 1e-7
  const positioned = (p: Ink): Ink => ({ left: (p.left + inset) * scale + epsilon, right: (p.right + inset) * scale - epsilon,
    top: p.top * scale + epsilon, bottom: p.bottom * scale - epsilon })
  let rawTop = core.top, rawBottom = core.bottom
  for (const p of music) {
    rawTop = Math.min(rawTop, p.top * scale); rawBottom = Math.max(rawBottom, p.bottom * scale)
  }
  // Clefs do not constrain inter-row music collisions, but they are fixed
  // painted ink in the completed single-staff row.
  // Strengthen only the scalar height proof, keeping the channels separate.
  const clefs = byClass('staff-clef').flatMap(clef => geometry.pieces(clef))
  for (const piece of clefs) {
    rawTop = Math.min(rawTop, piece.top * scale); rawBottom = Math.max(rawBottom, piece.bottom * scale)
  }
  // Ordinary directions precede a standalone heading; its tempo follows it.
  // Track only the former when composing these one-sided anchors.
  let headingTop = rawTop / scale
  const topRules = rules.filter(piece => piece.top * scale === core.top).map(positioned).filter(piece => piece.right > piece.left)
  const bottomRules = rules.filter(piece => piece.bottom * scale === core.bottom).map(positioned).filter(piece => piece.right > piece.left)
  const projection = { scale, xOffset: inset, epsilon }
  const topInk = scoreInkChannel(music, topRules, 'top', projection), bottomInk = scoreInkChannel(music, bottomRules, 'bottom', projection)
  // Lyrics are packed below local music before attachments move. Their
  // horizontal spans and row heights do not depend on beam directions. An
  // invariant music subset therefore gives a lower baseline for every row.
  // Only bottoms are constraints: exact music may move the lyrics down.
  if (numeric || byClass('verse').length && !staves.some(staff => staff.attributes['data-staff'] === 'bass')
    && nodes(node).filter(n => hasClass(n, 'measure')).every(m => nodes(m).filter(n => hasClass(n, 'staff')).length <= 1)) {
    const rows = numeric?.verses ?? new Map<number, Ink[]>()
    for (const staff of staves) for (const verse of findAll(staff, n => hasClass(n, 'verse') && n.children.length > 0)) {
      if (!textContent(verse).replace(/[\s\u200B\u2800]/g, '')) continue
      const row = Number(/-v(\d+)/.exec(verse.attributes.id ?? '')?.[1] ?? 1)
      let pieces = rows.get(row)
      if (!pieces) { pieces = []; rows.set(row, pieces) }
      pieces.push(...geometry.pieces(verse))
    }
    if (rows.size) {
      const lyrics = [...rows.values()].map(pieces => union(pieces))
      const bottom = inkBottomAlongX(music, lyrics, attachmentGap / scale / 2, Math.max(...rules.map(piece => piece.bottom)))
      let baseline = Number.isFinite(bottom) ? bottom : union(music).bottom
      for (const [index, row] of [...rows.keys()].sort((a, b) => a - b).entries()) {
        const pieces = rows.get(row)!, bounds = union(pieces)
        const dy = baseline + (index === 0 ? style.musicLyricGap : style.lyricGap) / scale - bounds.top
        const moved = moveInk(bounds, 0, dy), bound = positioned(moved)
        rawBottom = Math.max(rawBottom, moved.bottom * scale)
        if (bound.right > bound.left) bottomInk.push(bound)
        baseline = bounds.bottom + dy
      }
    }
  }
  const available = width / scale - inset
  for (const attachment of attachments) {
    const ink = geometry.ink(attachment)
    if (ink.right <= ink.left || ink.bottom <= ink.top || ink.right - ink.left > available - style.attachmentWrapInset / scale) continue
    const dx = staffAttachmentShift(attachment, ink, available)
    const below = hasClass(attachment, 'dynam') || attachment.attributes['data-m3n-below'] === 'true'
    const gap = staffAttachmentGap(attachment, attachmentGap)
    // The exact attachment pass also clears clefs. Its one-sided anchored
    // extent can strengthen height without adding clefs to page collisions.
    for (const piece of clefs) if (overlapsX(moveInk(ink, dx, 0), piece, gap / 2)) {
      const height = ink.bottom - ink.top
      if (below) rawBottom = Math.max(rawBottom, (piece.bottom + gap + height) * scale)
      else {
        const top = piece.top - gap - height
        rawTop = Math.min(rawTop, top * scale)
        if (!hasClass(attachment, 'tempo')) headingTop = Math.min(headingTop, top)
      }
    }
    const local = (attachment.attributes['data-m3n-staff'] === undefined ? music : staffMusic)
      .filter(other => overlapsX(moveInk(ink, dx, 0), other, gap / 2))
    if (!local.length) continue
    const upperLimit = hasClass(attachment, 'tempo') ? (core.top - style.tempoStaffGap) / scale : Infinity
    const dy = below ? Math.max(...local.map(p => p.bottom)) + gap - ink.top
      : Math.min(upperLimit, Math.min(...local.map(p => p.top)) - gap) - ink.bottom
    for (const piece of geometry.pieces(attachment)) {
      const moved = moveInk(piece, dx, dy), bound = positioned(moved)
      if (below) rawBottom = Math.max(rawBottom, moved.bottom * scale)
      else {
        rawTop = Math.min(rawTop, moved.top * scale)
        if (!hasClass(attachment, 'tempo')) headingTop = Math.min(headingTop, moved.top)
      }
      if (bound.right > bound.left) (below ? bottomInk : topInk).push(bound)
    }
  }
  // Standalone section frames clear all music before they clear previously
  // placed directions. The fixed music subset therefore anchors an exact
  // one-sided proof without completing curves or the attachment pipeline.
  if (sectionHeadings.has(firstMeasure?.attributes.id ?? '')) for (const heading of byClass('reh')) {
    const ink = geometry.ink(heading)
    if (ink.right - ink.left > available - style.attachmentWrapInset / scale
      || findAll(heading, child => child.tagName === 'rect').length
      || findAll(heading, child => child.tagName === 'text' || child.tagName === 'tspan')
        .some(child => Number(child.attributes['font-size']) !== style.sectionLabel / scale)) continue
    const frame = staffHeadingFrame(ink)
    const pieces = new SvgGeometry(frame, measureText).pieces(frame), bounds = union(pieces)
    const dx = staffAttachmentShift(heading, bounds, available)
    const dy = headingTop - staffAttachmentGap(heading, attachmentGap) - bounds.bottom
    for (const piece of pieces) {
      const moved = moveInk(piece, dx, dy), bound = positioned(moved)
      rawTop = Math.min(rawTop, moved.top * scale)
      headingTop = Math.min(headingTop, moved.top)
      if (bound.right > bound.left) topInk.push(bound)
    }
  }
  const top = Math.min(core.top, ...topInk.map(p => p.top)), bottom = Math.max(core.bottom, ...bottomInk.map(p => p.bottom))
  // Height comparisons accept improvements strictly greater than 1e-7px.
  // Retain a separate scalar proof with a magnitude-dependent roundoff bound;
  // the more relaxed collision channels above keep their existing tolerance.
  const roundoff = 64 * Number.EPSILON * Math.max(1, Math.abs(rawTop), Math.abs(rawBottom))
  return { height: bottom - top, core, lowerBoundGeometry: { top, bottom, topInk, bottomInk },
    invariantHeightLowerBound: rawBottom - rawTop - roundoff }
}
