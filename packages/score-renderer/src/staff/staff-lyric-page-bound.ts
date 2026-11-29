import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { borrowStaffMeasure, positionStaffMeasure, type StaffPreparation } from './staff-engine.js'
import { staffLineExtras, type StaffLine } from './line-layout.js'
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
  const style = scoreLayoutConfig.staff, node = element('g'), music: Ink[] = []
  const extras = staffLineExtras(line, equal), inset = line.measures[0]!.inset
  let x = 0
  for (let index = 0; index < line.measures.length; index++) {
    const member = line.measures[index]!
    const model = borrowStaffMeasure(member.measure, index === 0, false, measure, spacing, style.engine.initialBassY, preparation)
    const target = member.body + (index ? 0 : member.head - inset) + extras[index]!
    positionStaffMeasure(model, target, x)
    const fixed = staffInvariantMusicInk([model])
    music.push(...fixed)
    const rules = element('g', { class: 'staff-line' })
    rules.numericInk = fixed.slice(0, 5)
    const staff = element('g', { class: 'staff' }, [rules])
    for (const entry of model.entries[0]!) for (let i = 0; i < entry.notes.length; i++) {
      const note = entry.notes[i]!, child = entry.item.children?.[i] ?? entry.item
      const cx = (note.headLeft + note.headRight) / 2
      for (const lyric of child.lyrics) {
        if (lyric.kind === 'placeholder') continue
        const value = lyric.kind === 'extender' ? '_' : lyric.text.replaceAll('~', ' ')
        const syllable = staffLyricDrawing(value, cx, (model.staves[0]!.y + staffMusicSize() * 2) + style.engine.lyricInitialOffset,
          Boolean(lyric.underlined && lyric.kind === 'text'), measure, preparation.lyricTexts)
        staff.children.push(element('g', { class: 'verse', id: `${child.id}-v${lyric.verseIndex}` }, [syllable]))
      }
    }
    node.children.push(element('g', { class: 'measure' }, [staff]))
    x += target
  }
  return staffSystemLowerBound(node, measure, width, new Set(), preparation.attachmentGap, false, music)
}
