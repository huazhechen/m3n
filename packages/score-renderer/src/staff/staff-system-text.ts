import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { SCORE_TEXT_FONT } from '@m3n/numbered-notation'
import { numberedHeadingLines } from '@m3n/notation'
import { element, nodes, type MeasureText } from './layout-svg.js'
import { STAFF_SCALE as scale } from './line-layout.js'
const style = scoreLayoutConfig.staff
export const staffSystemText = (value: string, x: number, y: number, size: number, cls: string, attrs: Record<string, string> = {}) => {
  const { 'data-m3n-staff': lane, ...textAttrs } = attrs
  return element('g', { class: cls, ...(lane === undefined ? {} : { 'data-m3n-staff': lane }) }, [
    element('text', { x: String(x), y: String(y), 'font-size': String(size / scale),
      'font-family': SCORE_TEXT_FONT, 'font-weight': String(scoreLayoutConfig.fonts.textWeight), ...textAttrs }, [value]),
  ])
}
export const staffSystemWrappedText = (value: string, x: number, y: number, cls: string, rawWidth: number, measureText: MeasureText, bold = false) => {
  const size = cls === 'tempo-direction' ? style.tempo : cls === 'reh' ? style.sectionLabel : style.annotation
  const rows = numberedHeadingLines(value, rawWidth - style.attachmentWrapInset / scale, size / scale, { measureText: (s: string, style: { fontSize: number }) => ({ w: measureText(s, style.fontSize, bold).width }) }, bold ? scoreLayoutConfig.fonts.boldWeight : scoreLayoutConfig.fonts.regularWeight)
  return element('g', { class: cls }, rows.map((s, i) => nodes(staffSystemText(s, x, y + i * size / scale, size, cls, bold ? { 'font-weight': String(scoreLayoutConfig.fonts.boldWeight) } : {}))[0]!))
}
