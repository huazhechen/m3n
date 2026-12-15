import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { borrowStaffMeasure, positionStaffMeasure, type StaffPreparation } from './staff-engine.js'
import { staffLineExtras, staffMeasureTarget, type StaffLine } from './line-layout.js'
import { staffInvariantMusicInk } from './staff-invariant-music.js'
import { staffSystemLowerBound } from './staff-system-lower-bound.js'
import { staffLyricDrawing } from './staff-lyric-drawing.js'
import { staffMusicSize } from './staff-music-font.js'
import { element, type Ink, type MeasureText } from './layout-svg.js'

/** A subset of the same positioned music and syllables used by engraving.
 * No relationships or movable attachments need to be built for this proof. */
export function staffLyricPageBound(line: StaffLine, width: number, measure: MeasureText, spacing: number,
  equal: boolean, preparation: StaffPreparation) {
  // An inline heading changes the horizontal origin of the whole row.
  if (line.measures.some(member => member.measure.melody.some(entry => entry.event.sectionLabel))) return undefined
  const style = scoreLayoutConfig.staff, music: Ink[] = [], rules: Ink[] = []
  const verses = new Map<number, Ink[]>()
  const extras = staffLineExtras(line, equal)
  let x = 0
  for (let index = 0; index < line.measures.length; index++) {
    const member = line.measures[index]!
    const model = borrowStaffMeasure(member.measure, index === 0, false, measure, spacing, style.engine.initialBassY, preparation)
    const target = staffMeasureTarget(member, index, extras[index]!)
    positionStaffMeasure(model, target, x)
    const fixed = staffInvariantMusicInk([model])
    music.push(...fixed)
    rules.push(...fixed.slice(0, 5))
    for (const entry of model.entries[0]!) for (let i = 0; i < entry.notes.length; i++) {
      const note = entry.notes[i]!, child = entry.item.children?.[i] ?? entry.item
      const cx = (note.headLeft + note.headRight) / 2
      for (const lyric of child.lyrics) {
        if (lyric.kind === 'placeholder') continue
        const value = lyric.kind === 'extender' ? '_' : lyric.text.replaceAll('~', ' ')
        const syllable = staffLyricDrawing(value, cx, (model.staves[0]!.y + staffMusicSize() * 2) + style.engine.lyricInitialOffset,
          Boolean(lyric.underlined && lyric.kind === 'text'), measure, preparation.lyricTexts)
        if (!value.replace(/[\s\u200B\u2800]/g, '')) continue
        const row = verses.get(lyric.verseIndex)
        if (row) row.push(...syllable.numericInk!)
        else verses.set(lyric.verseIndex, [...syllable.numericInk!])
      }
    }
    x += target
  }
  // The invariant subset has no tree transforms. Pass the same painted
  // numeric boxes directly instead of reconstructing and traversing SVG.
  return staffSystemLowerBound(element('g'), measure, width, new Set(), preparation.attachmentGap, false, music, undefined, { rules, verses })
}
