import { scoreLayoutConfig, scoreAttachmentGap, scoreAttachmentHeight, scoreRhythmicGapWeight } from '@m3n/numbered-notation/layout'
import { lyricSpacing, hasLyricHyphen, lyricHyphenAdvance } from '@m3n/numbered-notation'
import { engravedScoreIntervals, engravedScoreTies } from '@m3n/notation'
import type { StaffDocument, StaffEvent, StaffMeasure } from './staff-document.js'
import { SvgGeometry, type MeasureText } from './layout-svg.js'
import { ledgerGeometry, staffArcEntrySpan, staffMusicSize, staffGlyphMetrics, staffSignatureAdvance, type StaffGlyph } from './staff-music-font.js'
import { staffDuration } from './staff-duration.js'
import { staffTiePorts } from './staff-tie-ports.js'
import { drawStaffBar, repeatBarOffset } from './staff-bar-drawing.js'
import type { Head, Signature, SymbolPlacement, PreparedNote, PreparedMeasure, StaffPreparation } from './staff-measure-model.js'

const style = scoreLayoutConfig.staff
export const STAFF_SCALE = style.engine.scale
const keys = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']
const fifths = (key: string) => {
  const index = keys.indexOf(key)
  if (index < 0) throw new Error(`五线谱不支持调号：${key}`)
  return index - 7
}
const alterations = (key: string) => (fifths(key) < 0 ? ['b', 'e', 'a', 'd', 'g', 'c', 'f'] : ['f', 'c', 'g', 'd', 'a', 'e', 'b']).slice(0, Math.abs(fifths(key)))
const accidentalGlyphs: Record<string, StaffGlyph> = { '#': 'accidentalSharp', b: 'accidentalFlat', n: 'accidentalNatural', '##': 'accidentalDoubleSharp', bb: 'accidentalDoubleFlat' }
export function staffPitchY(key: string, bass: boolean): number {
  const [pitch, octave] = key.split('/')
  const step = 'cdefgab'.indexOf(pitch![0]!) + Number(octave) * 7
  if (!Number.isFinite(step) || !/^[a-g][#b]*\/-?\d+$/.test(key)) throw new Error(`五线谱音高无效：${key}`)
  return (staffMusicSize() * 2) - (step - (bass ? 2 * 7 + 4 : 4 * 7 + 2)) * (staffMusicSize() / 8)
}
function keySignature(key: string, previous: string | undefined, bass: boolean): Signature {
  const next = fifths(key), old = previous === undefined ? 0 : fifths(previous)
  const symbols: SymbolPlacement[] = []
  let x = 0
  const sharpYs = bass ? [5, 6.5, 4.5, 6, 7.5, 5.5, 7].map(y => y * (staffMusicSize() / 4)) : [4, 5.5, 3.5, 5, 6.5, 4.5, 6].map(y => y * (staffMusicSize() / 4))
  const flatYs = bass ? [7, 5.5, 7.5, 6, 8, 6.5, 8.5].map(y => y * (staffMusicSize() / 4)) : [6, 4.5, 6.5, 5, 7, 5.5, 7.5].map(y => y * (staffMusicSize() / 4))
  const add = (glyph: StaffGlyph, y: number) => {
    const m = staffGlyphMetrics(glyph)
    let position = x - m.left
    if (symbols.at(-1)?.glyph === glyph) {
      const ys = glyph === 'accidentalSharp' || (glyph === 'accidentalNatural' && old > 0) ? sharpYs : flatYs
      // One step for the whole group: allow only slight ink-box overlap,
      // and keep the outline clearance for every vertical transition.
      const step = Math.max(m.right - m.left - staffMusicSize() / 4 * 0.08,
        ...ys.slice(1).map((y, i) => staffSignatureAdvance(glyph, y - ys[i]!)))
      position = symbols.at(-1)!.x + step
    }
    symbols.push({ glyph, x: position, y })
    x = Math.max(x, position + m.right)
  }
  if (old && (Math.sign(old) !== Math.sign(next) || Math.abs(next) < Math.abs(old))) {
    for (let i = Math.sign(old) === Math.sign(next) ? Math.abs(next) : 0; i < Math.abs(old); i++)
      add('accidentalNatural', (old > 0 ? sharpYs : flatYs)[i]!)
    if (next) x += staffMusicSize() / 4 * 0.6
  }
  for (let i = 0; i < Math.abs(next); i++) add(next > 0 ? 'accidentalSharp' : 'accidentalFlat', (next > 0 ? sharpYs : flatYs)[i]!)
  return { symbols, width: x + (symbols.length ? staffMusicSize() / 4 * 0.3 : 0) }
}
function meterSignature(count: number, unit: number): Signature {
  const symbols: SymbolPlacement[] = []
  const rows = [count, unit].map(value => {
    let x = 0
    const digits = [...String(value)].map(digit => {
      const glyph = `time${digit}` as StaffGlyph, metrics = staffGlyphMetrics(glyph)
      const symbol = { glyph, x, y: 0 }
      x += metrics.advance
      return { symbol, metrics }
    })
    const left = Math.min(...digits.map(({ symbol, metrics }) => symbol.x + metrics.left))
    const right = Math.max(...digits.map(({ symbol, metrics }) => symbol.x + metrics.right))
    const top = Math.min(...digits.map(({ metrics }) => metrics.top))
    const bottom = Math.max(...digits.map(({ metrics }) => metrics.bottom))
    return { digits, left, width: right - left, centerY: (top + bottom) / 2 }
  })
  const width = Math.max(...rows.map(row => row.width))
  for (const [index, row] of rows.entries()) for (const { symbol } of row.digits) {
    symbols.push({ ...symbol, x: symbol.x + (width - row.width) / 2 - row.left,
      y: staffMusicSize() * (index ? 1.75 : 1.25) - row.centerY })
  }
  // SMuFL time digits are centred on their origin, unlike ordinary text.
  // Centre the complete painted fraction on the middle staff line as well.
  const top = Math.min(...symbols.map(s => s.y + staffGlyphMetrics(s.glyph).top))
  const bottom = Math.max(...symbols.map(s => s.y + staffGlyphMetrics(s.glyph).bottom))
  const dy = staffMusicSize() * 1.5 - (top + bottom) / 2
  for (const symbol of symbols) symbol.y += dy
  return { symbols, width: width + staffMusicSize() / 4 * .6 }
}
function appendSignature(target: Signature, next: Signature) {
  target.symbols.push(...next.symbols.map(symbol => ({ ...symbol, x: symbol.x + target.width })))
  target.width += next.width
}
/** Only immutable local descriptors belong to a task; candidate anchors are fresh. */
export function createStaffPreparation(document?: StaffDocument, minimumLyricGap = 0, linearStaffComfort = false): StaffPreparation {
  if (!Number.isFinite(minimumLyricGap) || minimumLyricGap < 0) throw new Error('歌词最小间距必须为非负有限数值。')
  const attachmentGap = scoreAttachmentGap('staff')
  const incomingTies = new Set<string>()
  const branchStarts = new Set(document ? [
    ...engravedScoreIntervals(document.score).filter(interval => interval.openStart).map(interval => interval.start),
    ...[...document.score.parts.values()].flatMap(part => ['melody', 'bass'].flatMap(lane =>
      engravedScoreTies(part[lane as 'melody' | 'bass']).filter(tie => tie.openStart).map(tie => tie.end.sourceStart))),
  ] : [])
  for (const lane of ['melody', 'bass'] as const) {
    let previous: StaffEvent | undefined
    for (const measure of document?.measures ?? []) for (const entry of measure[lane]) {
      if (previous?.event.tie) incomingTies.add(entry.children?.[0]?.id ?? entry.id)
      previous = entry
    }
  }
  const measures = new WeakMap<StaffMeasure, Map<string, PreparedMeasure>>()
  return {
    attachmentGap, lyricAttributes: new WeakMap(), lyricTexts: new Map(),
    measure(measure, first, hasBass, measureText) {
      let variants = measures.get(measure)
      if (!variants) { variants = new Map(); measures.set(measure, variants) }
      const key = `${first}:${hasBass}`
      let prepared = variants.get(key)
      if (!prepared) {
        prepared = prepareMeasure(measure, first, hasBass, measureText, incomingTies, attachmentGap / STAFF_SCALE, linearStaffComfort)
        if (minimumLyricGap > 0) prepared.metrics.minimumLyricGap = minimumLyricGap
        if ([...measure.melody, ...measure.bass].some(entry => branchStarts.has(entry.event.sourceStart)))
          prepared.metrics.tieLeading = Math.max(prepared.metrics.tieLeading ?? 0, staffArcEntrySpan())
        variants.set(key, prepared)
      }
      return prepared
    },
  }
}
/** A pitch-only decision made before spacing and engraving. Close groups on
 * a lane with visible lyrics prefer upward stems; layout never retries them. */
function stemDirection(ys: readonly number[], hasLyrics: boolean): number {
  const space = staffMusicSize() / 4, middle = 6 * space
  const mean = ys.reduce((sum, y) => sum + y, 0) / ys.length
  const top = Math.min(...ys), bottom = Math.max(...ys)
  const near = top >= 4 * space && bottom <= 8 * space
    && Math.abs(mean - middle) <= space && Math.abs((top + bottom) / 2 - middle) <= space
  return hasLyrics && near || mean > middle ? 1 : -1
}
function hasVisibleLyrics(items: readonly StaffEvent[]): boolean {
  return items.some(item => (item.children ?? [item]).some(note => note.lyrics.some(lyric =>
    lyric.kind === 'extender' || lyric.kind !== 'placeholder' && Boolean(lyric.text.replace(/[\s\u200B\u2800]/g, '')))))
}

const marks: Record<string, StaffGlyph> = { str: 'articAccentAbove', tip: 'articStaccatoAbove', brk: 'articStaccatissimoAbove', hold: 'articTenutoAbove', fermata: 'fermataAbove', breath: 'breathMarkComma', tr: 'ornamentTrill', prall: 'ornamentShortTrill' }
function prepareNote(item: StaffEvent, bass: boolean, accidentalState: Map<string, string>, key: string, grace = false, beamedGrace = false, attachmentGap = style.attachmentGap / STAFF_SCALE, hasLyrics = false): PreparedNote {
  const { dur, dots } = staffDuration(item.beats), rest = item.event.kind === 'rest'
  const ys = rest ? [(staffMusicSize() * 1.5)] : item.pitches.map(p => staffPitchY(p.key, bass))
  const direction = grace || rest ? 1 : stemDirection(ys, hasLyrics)
  const head: StaffGlyph = rest ? `rest${dur}` as StaffGlyph : item.event.unpitched ? 'noteheadXBlack' : dur === 1 ? 'noteheadWhole' : dur === 2 ? 'noteheadHalf' : 'noteheadBlack'
  const size = (grace ? (style.music * style.graceRatio) : style.music) / STAFF_SCALE, headWidth = staffGlyphMetrics(head, size).right - staffGlyphMetrics(head, size).left
  const ordered = ys.map((y, index) => ({ y, index })).sort((a, b) => direction * (b.y - a.y))
  const heads: Head[] = ys.map(y => ({ x: 0, y }))
  let displaced = false
  for (let i = 1; i < ordered.length; i++) {
    displaced = Math.abs(ordered[i]!.y - ordered[i - 1]!.y) <= (staffMusicSize() / 8) && !displaced
    heads[ordered[i]!.index]!.x = displaced ? direction * (headWidth - (staffMusicSize() / 4 * 0.1)) : 0
  }
  const symbols: SymbolPlacement[] = []
  const graces: PreparedNote['graces'] = []
  let graceWidth = 0
  // Grace accidentals precede host accidentals in performed order.
  if (!grace) for (const [groupIndex, group] of (item.graces ?? []).entries()) for (const [pitchIndex, pitch] of group.pitches.entries()) {
    const child = { ...item, pitches: [pitch], beats: 4 / group.duration, graces: [], lyrics: [], event: { ...item.event, kind: 'note' as const, postfixes: [] } }
    const note = prepareNote(child, bass, accidentalState, key, true, group.pitches.length > 1, attachmentGap)
    graces.push({ note, x: graceWidth + note.left, slash: group.slash && pitchIndex === 0, group: groupIndex }); graceWidth += note.left + note.after + note.size / 4 * .5
  }
  let left = Math.max(0, -Math.min(...heads.map(h => h.x)))
  let after = Math.max(...heads.map(h => h.x)) + headWidth
  const accidentalColumns: Array<{ x: number; top: number; bottom: number }> = []
  if (!rest && !item.event.unpitched) for (const { y, index } of ordered) {
    const pitch = item.pitches[index]!, identity = `${pitch.key[0]}/${pitch.key.split('/')[1]}`
    const defaultValue = alterations(key).includes(pitch.key[0]!) ? fifths(key) < 0 ? 'b' : '#' : ''
    const current = accidentalState.get(identity) ?? defaultValue, actual = pitch.accidental === 'n' ? '' : pitch.accidental
    // The first explicit spelling of a pitch after a barline or key change
    // may be a courtesy reminder even when it matches the key signature.
    if (current !== actual || (pitch.explicit && !accidentalState.has(identity))) {
      const glyph = accidentalGlyphs[actual || 'n']
      if (!glyph) throw new Error(`五线谱无法表示变音记号：${actual}`)
      const m = staffGlyphMetrics(glyph, size)
      const top = y + m.top, bottom = y + m.bottom
      let right = -left - (staffMusicSize() / 4 * 0.3)
      for (const previous of accidentalColumns) if (top < previous.bottom + (staffMusicSize() / 4 * 0.3) && bottom + (staffMusicSize() / 4 * 0.3) > previous.top) right = Math.min(right, previous.x - (staffMusicSize() / 4 * 0.3))
      const x = right - m.right
      symbols.push({ glyph, x, y, size }); accidentalColumns.push({ x: x + m.left, top, bottom })
    }
    accidentalState.set(identity, actual)
  }
  for (const symbol of symbols) left = Math.max(left, -symbol.x - staffGlyphMetrics(symbol.glyph, size).left)
  for (let dot = 0; dot < dots; dot++) for (const y of [...new Set(ys.map(y => y % (staffMusicSize() / 4) === 0 ? y - (staffMusicSize() / 8) : y))])
    symbols.push({ glyph: 'augmentationDot', x: after + (staffMusicSize() / 4 * 0.3) + dot * (staffMusicSize() / 4 * 0.5), y, size })
  if (dots) after += (staffMusicSize() / 4 * 0.3) + dots * (staffMusicSize() / 4 * 0.5)
  // Host flags are measured after beam membership is known; only single graces need flags.
  if (grace && !beamedGrace && !rest && dur >= 8) after = Math.max(after, headWidth + staffGlyphMetrics(`flag${dur}Up` as StaffGlyph, size).right)
  if (grace && !rest && ys.some(y => y <= staffMusicSize() - staffMusicSize() / 4 || y >= staffMusicSize() * 2 + staffMusicSize() / 4)) {
    left = Math.max(left, size / 4 * .35)
    after = Math.max(after, headWidth + size / 4 * .35)
  }
  if (!grace) {
    let markTop = Math.min(staffMusicSize(), Math.min(...ys) + staffGlyphMetrics(head, size).top) - attachmentGap
    for (const value of item.event.postfixes) if (marks[value]) {
      const glyph = marks[value]!, base = staffGlyphMetrics(glyph)
      const height = scoreAttachmentHeight(value)
      const size = height === undefined ? staffMusicSize() : staffMusicSize() * height / STAFF_SCALE / (base.bottom - base.top)
      const m = staffGlyphMetrics(glyph, size)
      symbols.push({ glyph, size, x: headWidth / 2 - (m.left + m.right) / 2, y: markTop - m.bottom })
      markTop -= m.bottom - m.top + attachmentGap
      left = Math.max(left, (m.right - m.left - headWidth) / 2)
      after = Math.max(after, (m.right - m.left + headWidth) / 2)
    }
    if (item.event.postfixes.includes('arp')) left += (staffMusicSize() / 4 * 1.2)
  }
  if (graces.length) left += graceWidth + (staffMusicSize() / 4 * 0.5)
  return { item, dur, dots, size, rest, direction, head, attachmentGap, heads, symbols, left, after, signature: { symbols: [], width: 0 }, graces, graceWidth }
}
function beamGroups(count: number, unit: number) {
  if (count > 3 && count % 3 === 0) return Array.from({ length: count / 3 }, () => 12 / unit)
  return Array.from({ length: Math.ceil(count * 4 / unit) }, () => 1)
}
function prepareMeasure(measure: StaffMeasure, first: boolean, hasBass: boolean, measureText: MeasureText, incomingTies: ReadonlySet<string>, attachmentGap: number, linearStaffComfort: boolean): PreparedMeasure {
  const signatures: Signature[] = [], beams: PreparedMeasure['beams'] = []
  const entries = [measure.melody, ...(hasBass ? [measure.bass] : [])].map((items, lane) => {
    const hasLyrics = hasVisibleLyrics(items)
    const bass = lane === 1, signature: Signature = { symbols: [], width: 0 }
    if (first) {
      signature.width = style.rowClefInset / STAFF_SCALE
      const glyph = bass ? 'fClef' : 'gClef', m = staffGlyphMetrics(glyph)
      appendSignature(signature, { symbols: [{ glyph, x: -m.left, y: bass ? (staffMusicSize() / 4) * 5 : (staffMusicSize() / 4) * 7 }], width: m.right - m.left + (staffMusicSize() / 4 * 1) })
    }
    if (first || measure.key !== measure.previousKey) appendSignature(signature, keySignature(measure.key, first ? undefined : measure.previousKey, bass))
    if (measure.showMeter) appendSignature(signature, meterSignature(measure.meterCount, measure.meterUnit))
    // Mid-system signatures share their origin with the preceding measure's
    // closing bar. Reserve real ink clearance before the first glyph as well
    // as after the signature; the same width feeds line planning and drawing.
    if (!first && signature.symbols.length) {
      const inset = measure.joinsPreviousRepeat
        ? staffMusicSize() / 4 * 1.05 + staffGlyphMetrics('repeatDot').right + staffMusicSize() / 4
        : staffMusicSize() / 4 * .55
      for (const symbol of signature.symbols) symbol.x += inset
      signature.width += inset
    }
    signatures.push(signature)
    let key = measure.key, meter = `${measure.meterCount}/${measure.meterUnit}`
    const accidentals = new Map<string, string>()
    const laneEntries = items.map(item => {
      if (item.key !== key) accidentals.clear()
      const nextMeter = `${item.event.meterCount ?? measure.meterCount}/${item.event.meterUnit ?? measure.meterUnit}`
      const inline: Signature = { symbols: [], width: 0 }
      if (item.onset > 0 && item.key !== key) appendSignature(inline, keySignature(item.key, key, bass))
      if (item.onset > 0 && nextMeter !== meter) appendSignature(inline, meterSignature(item.event.meterCount!, item.event.meterUnit!))
      key = item.key; meter = nextMeter
      const notes = (item.children ?? [item]).map(child => prepareNote(child, bass, accidentals, key, false, false, attachmentGap, hasLyrics))
      if (inline.width) { notes[0]!.signature = inline; notes[0]!.left += inline.width + (staffMusicSize() / 4 * 0.6) }
      return { item, notes }
    })
    let pending: number[] = [], bucket = '', previousKey = measure.key, index = 0
    const flat = laneEntries.flatMap(entry => entry.notes)
    const flush = () => {
      if (pending.length > 1) beams.push({ lane, indices: pending })
      pending = []
    }
    for (const entry of laneEntries) {
      const count = entry.item.event.meterCount ?? measure.meterCount, unit = entry.item.event.meterUnit ?? measure.meterUnit
      const groups = beamGroups(count, unit), period = groups.reduce((sum, n) => sum + n, 0)
      const position = entry.item.onset + (measure.beatOffset ?? 0), cycle = Math.floor((position + 1e-7) / period)
      let within = position - cycle * period, group = 0
      while (group + 1 < groups.length && within + 1e-7 >= groups[group]!) within -= groups[group++]!
      const next = `${count}/${unit}:${cycle}:${group}`
      if (next !== bucket || previousKey !== entry.item.key || entry.item.children) flush()
      for (const note of entry.notes) {
        if (note.rest || note.dur < 8) flush()
        else pending.push(index)
        index++
      }
      if (entry.item.children) flush()
      bucket = next; previousKey = entry.item.key
    }
    flush()
    for (const beam of beams.filter(beam => beam.lane === lane)) {
      const notes = beam.indices.map(i => flat[i]!), ys = notes.flatMap(note => note.heads.map(head => head.y))
      const direction = stemDirection(ys, hasLyrics)
      for (const note of notes) {
        if (note.direction === direction) continue
        const oldLeft = Math.max(0, -Math.min(...note.heads.map(h => h.x)))
        note.direction = direction
        const headWidth = staffGlyphMetrics(note.head, note.size).right
        const heads = [...note.heads].sort((a, b) => direction * (b.y - a.y))
        let displaced = false
        const headSequence = heads
        for (let i = 0; i < headSequence.length; i++) {
          const head = headSequence[i]!
          displaced = i > 0 && Math.abs(head.y - heads[i - 1]!.y) <= (staffMusicSize() / 8) && !displaced
          head.x = displaced ? direction * (headWidth - (staffMusicSize() / 4 * 0.1)) : 0
        }
        const newLeft = Math.max(0, -Math.min(...heads.map(h => h.x))), shift = Math.max(0, newLeft - oldLeft)
        note.left += shift
        for (const symbol of note.symbols) if (symbol.glyph.startsWith('accidental')) symbol.x -= shift
        note.after = Math.max(note.after, Math.max(...heads.map(h => h.x)) + headWidth)
      }
    }
    const beamed = new Set(beams.filter(beam => beam.lane === lane).flatMap(beam => beam.indices))
    for (const [i, note] of flat.entries()) if (!note.rest && note.dur >= 8 && !beamed.has(i)) {
      const head = staffGlyphMetrics(note.head, note.size)
      const flag = staffGlyphMetrics(`flag${note.dur}${note.direction === 1 ? 'Up' : 'Down'}` as StaffGlyph, note.size)
      const stemX = note.direction === 1 ? head.right - note.size / 4 * .05 : note.size / 4 * .05
      note.left = Math.max(note.left, -stemX - flag.left)
      note.after = Math.max(note.after, stemX + flag.right)
    }
    return laneEntries
  })
  const timed = entries.flatMap((lane, laneIndex) => lane.flatMap(entry => entry.notes.map((note, i) => ({ note, laneIndex,
    onset: entry.item.children ? entry.item.onset + i * entry.item.beats / entry.notes.length : entry.item.onset,
    duration: entry.item.children ? entry.item.beats / entry.notes.length : entry.item.beats }))))
  const onsets = [...new Set(timed.map(({ onset }) => Math.round(onset * 1e8) / 1e8))].sort((a, b) => a - b)
  const columns = onsets.map((onset, onsetIndex) => {
    const notes = timed.filter(value => Math.abs(value.onset - onset) < 1e-7)
    const column = { left: 0, after: 0, comfortLeft: 0, comfortAfter: 0, lyricLeft: 0, lyricAfter: 0, rhythmLeft: 0, rhythmAfter: 0, naturalAdvance: 0, structural: false, lyricRows: [] as Array<{ lane: string; left: number; after: number }> }
    let projectingInk = false, ledgerSide = 0
    for (const { note, laneIndex } of notes) {
      column.structural ||= Boolean(note.signature.width)
      const chord = note.item.chord ? measureText(note.item.chord, scoreLayoutConfig.staff.chord / STAFF_SCALE).width / 2 : 0
      column.left = Math.max(column.left, note.left)
      column.after = Math.max(column.after, note.after)
      column.comfortLeft = Math.max(column.comfortLeft, note.left)
      column.comfortAfter = Math.max(column.comfortAfter, note.after)
      if (chord) column.lyricRows.push({ lane: `harmony-${laneIndex}`, left: chord, after: chord })
      // Ledger rules project past the head. The old generous constant gap
      // hid this ink; rhythmic tightening must reserve the visible rules.
      if (!note.rest) {
        const space = staffMusicSize() / 4
        const ledgerHeads = note.heads.filter(head => head.y <= staffMusicSize() - space || head.y >= staffMusicSize() * 2 + space)
        if (!hasBass && notes.length === 1 && note.head === 'noteheadBlack' && note.heads.length === 1 && ledgerHeads.length && !note.graces.length)
          ledgerSide = ledgerHeads[0]!.y < staffMusicSize() ? -1 : 1
        projectingInk ||= ledgerHeads.length > 0 || note.symbols.some(symbol => symbol.glyph.startsWith('accidental'))
        const reach = space * (ledgerGeometry.reach + ledgerGeometry.halfStroke)
        for (const head of ledgerHeads) {
          column.left = Math.max(column.left, -head.x + reach)
          column.after = Math.max(column.after, head.x + staffGlyphMetrics(note.head, note.size).right + reach)
        }
      }
      const center = staffGlyphMetrics(note.head).right / 2
      for (const lyric of note.item.lyrics) {
        if (lyric.kind !== 'text' || !lyric.text.replace(/[\s\u200B\u2800]/g, '')) continue
        const ink = measureText(lyric.text.replaceAll('~', ' '), lyricSpacing.fontSize / STAFF_SCALE)
        const half = ink.width / 2
        const underline = lyric.underlined ? style.lyricUnderlineHalfWidth / STAFF_SCALE : 0
        const left = half - Math.min(0, ink.left, -underline) - center
        const after = Math.max(half + underline, ink.right - half) + center
          + (hasLyricHyphen(lyric) ? lyricHyphenAdvance(lyricSpacing.fontSize) / STAFF_SCALE : 0)
        column.lyricLeft = Math.max(column.lyricLeft, left)
        column.lyricAfter = Math.max(column.lyricAfter, after)
        const lane = `lyrics-${laneIndex}-${lyric.verseIndex}`
        const row = column.lyricRows.find(row => row.lane === lane)
        if (row) { row.left = Math.max(row.left, left); row.after = Math.max(row.after, after) }
        else column.lyricRows.push({ lane, left, after })
      }
    }
    const ordinaryHead = staffGlyphMetrics('noteheadBlack')
    const end = Math.max(...timed.map(value => value.onset + value.duration))
    const duration = (onsets[onsetIndex + 1] ?? end) - onset
    const nextOnset = onsets[onsetIndex + 1]
    const nextDuration = nextOnset === undefined ? undefined : (onsets[onsetIndex + 2] ?? end) - nextOnset
    const weight = nextOnset === undefined ? style.rhythmicWeight(duration)
      : scoreRhythmicGapWeight(duration, nextDuration, style.groupSpacingRatio, .75, style.rhythmicWeight)
    // Keep the full pair weight for hard spacing. Only surplus allocation is capped.
    const comfortWeight = linearStaffComfort ? undefined : nextOnset === undefined ? Math.sqrt(duration)
      : scoreRhythmicGapWeight(duration, nextDuration, style.groupSpacingRatio, .75, Math.sqrt)
    column.naturalAdvance = ordinaryHead.right - ordinaryHead.left
      + weight * staffMusicSize() / 4 * style.spacingIncrementSpaces
    column.rhythmLeft = (ordinaryHead.right - ordinaryHead.left) / 2
    column.rhythmAfter = Math.max(0, column.naturalAdvance - column.rhythmLeft)
    // Preserve the old comparison baseline, including its ledger clearance.
    return { ...column, comfortLeft: linearStaffComfort ? column.left : column.comfortLeft,
      comfortAfter: linearStaffComfort ? column.after : column.comfortAfter, duration: column.structural ? undefined : duration, projectingInk, ledgerSide, comfortWeight }
  })
  // Tie readability is a sparse hard constraint on the same shared column
  // solver as music and lyrics; it never changes rhythm/stretch weights.
  const ties: Array<{ start: number; end: number; minimum: number }> = []
  const noteColumns = new Map(timed.map(value => [value.note, onsets.findIndex(onset => Math.abs(onset - value.onset) < 1e-7)]))
  const columnFor = (note: PreparedNote) => noteColumns.get(note)!
  const tieMinimum = staffMusicSize() / 4
  const reserve = (a: PreparedNote, b: PreparedNote) => {
    const minimum = Math.max(...a.heads.slice(0, b.heads.length).map((_, i) =>
      staffTiePorts(a, i).start - staffTiePorts(b, i, a.direction).end + tieMinimum))
    if (Number.isFinite(minimum)) ties.push({ start: columnFor(a), end: columnFor(b), minimum })
  }
  let tieLeading = 0, tieTrailing = 0
  for (const lane of entries) {
    let previous: PreparedMeasure['entries'][number][number] | undefined
    for (const entry of lane) {
      if (previous?.item.event.tie) reserve(previous.notes.at(-1)!, entry.notes[0]!)
      for (const slot of entry.item.event.tupletTies ?? [])
        if (entry.notes[slot] && entry.notes[slot + 1]) reserve(entry.notes[slot]!, entry.notes[slot + 1]!)
      previous = entry
    }
    const firstNote = lane[0]?.notes[0], lastEntry = lane.at(-1), lastNote = lastEntry?.notes.at(-1)
    if (first && firstNote && incomingTies.has(firstNote.item.id))
      tieLeading = Math.max(tieLeading, ...firstNote.heads.map((_, i) => tieMinimum - staffTiePorts(firstNote, i).end))
    if (lastNote && lastEntry!.item.event.tie)
      tieTrailing = Math.max(tieTrailing, ...lastNote.heads.map((_, i) => staffTiePorts(lastNote, i).start + tieMinimum))
  }
  const joined = Boolean(measure.joinsPreviousRepeat && !first)
  const signatureRight = Math.max(0, ...signatures.flatMap(signature => signature.symbols.map(symbol =>
    symbol.x + staffGlyphMetrics(symbol.glyph, symbol.size).right)))
  const opening = joined ? 'rptboth' : measure.source.left
  const openingX = !joined && opening?.startsWith('rpt') ? repeatBarOffset(signatures) : 0
  const openingType = opening && opening !== 'invis' ? opening : !first ? measure.previousBar ?? 'single' : 'invis'
  const barInk = (type: string | undefined, left: boolean) => {
    if (type === 'invis') return { left: 0, right: 0 }
    const node = drawStaffBar(type, 0, 0, left)
    const ink = new SvgGeometry(node, measureText).ink(node)
    return { left: ink.left, right: ink.right }
  }
  // A preceding bar is painted by the previous measure; its rightmost ink
  // still bounds this measure's first visible interval.
  const openingInk = barInk(openingType, Boolean(opening && opening !== 'invis'))
  const prefixRight = Math.max(signatureRight, openingX + openingInk.right)
  const start = prefixRight + (first ? style.rowStartClearance / STAFF_SCALE : 0)
  const leading = !first && (signatureRight > 0 || openingType !== 'invis')
  const closing = measure.source.right !== 'invis'
  const endInset = closing ? Math.max(0, -barInk(measure.source.right, false).left) : 0
  const multiRestWidth = measure.source.interlude ? (staffMusicSize() / 4 * 5.9) : measure.source.multiRest ? Math.max((staffMusicSize() / 4 * 4.3), measureText(String(measure.source.multiRest), scoreLayoutConfig.staff.restCount / STAFF_SCALE, true).width) + (staffMusicSize() / 4 * 1.6) : 0
  const headWidth = staffGlyphMetrics('noteheadBlack').right - staffGlyphMetrics('noteheadBlack').left
  const increment = staffMusicSize() / 4 * style.spacingIncrementSpaces
  const weights = columns.map(column => Math.max(0, (column.naturalAdvance - headWidth) / increment))
  return { entries, signatures, beams, metrics: { start, endInset, leading, closing, multiRestWidth, columns, ties, tieLeading, tieTrailing,
    maximumStretchWeight: linearStaffComfort ? Infinity : 1 }, onsets, weights }
}
