import { element, setNumericPath, type XmlNode } from './layout-svg.js'
import { staffLinePath } from './staff-glyph-primitive.js'
import { staffMusicSize, staffGlyph } from './staff-music-font.js'
import type { Signature } from './staff-measure-model.js'

export function staffLine(x1: number, y1: number, x2: number, y2: number, width = (staffMusicSize() / 4 * 0.1), cls?: string): XmlNode {
  const node = element('path', { stroke: '#000', 'stroke-width': String(width), fill: 'none', ...(cls ? { class: cls } : {}) })
  setNumericPath(node, staffLinePath(x1, y1, x2, y2))
  return node
}
/** A start repeat follows the row's clef/key/meter, then reserves its dots
 * plus one staff space before the first music ink. */
export function repeatBarOffset(signatures: Signature[]): number {
  const width = Math.max(...signatures.map(signature => signature.width))
  return width + (width ? staffMusicSize() / 4 * .6 : 0)
}
export function drawStaffBar(type: string | undefined, x: number, y: number, left = false): XmlNode {
  const lines: XmlNode[] = [], bar = type ?? (left ? 'invis' : 'single')
  const rule = (dx: number, width = (staffMusicSize() / 4 * 0.16)) => {
    const line = staffLine(x + dx, y + staffMusicSize(), x + dx, y + staffMusicSize() * 2, width)
    line.attributes['data-m3n-join'] = `bar-${x + dx},${y}`
    lines.push(line)
  }
  if (bar !== 'invis') {
    if (bar === 'dbl') { rule(-(staffMusicSize() / 4 * 0.3)); rule(0) }
    else if (bar === 'end') { rule(-(staffMusicSize() / 4 * 0.5)); rule(-(staffMusicSize() / 4 * 0.1), (staffMusicSize() / 4 * 0.48)) }
    else if (bar.startsWith('rpt')) {
      if (bar === 'rptboth') { rule(0, staffMusicSize() / 4 * .48); rule(-staffMusicSize() / 4 * .6); rule(staffMusicSize() / 4 * .6) }
      else { rule((left ? 1 : -1) * (staffMusicSize() / 4 * 0.1), (staffMusicSize() / 4 * 0.48)); rule((left ? 1 : -1) * (staffMusicSize() / 4 * 0.6)) }
      for (const sign of bar === 'rptboth' ? [-1, 1] : [left ? 1 : -1]) for (const dy of [(staffMusicSize() * 1.5) - (staffMusicSize() / 8), (staffMusicSize() * 1.5) + (staffMusicSize() / 8)])
        lines.push(staffGlyph('repeatDot', x + sign * (staffMusicSize() / 4 * 1.2) - (staffMusicSize() / 4 * 0.15), y + dy))
    } else rule(0)
  }
  return element('g', { class: 'staff-bar' }, lines)
}
