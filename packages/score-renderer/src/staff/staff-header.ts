import { scoreHeaderCreditTop, scoreLayoutConfig, scoreVerticalSpacing } from '@m3n/numbered-notation/layout'
import { SCORE_TEXT_FONT, SCORE_TITLE_FONT, SCORE_TITLE_WEIGHT } from '@m3n/numbered-notation'
import {
  numberedHeadingLines,
  numberedHeaderContent,
  sectionOrderLabels,
  sectionVisitKey,
  keyLabel,
  type ScoreDocument,
} from '@m3n/notation'
import { element, type XmlNode, type MeasureText, type Ink, overlapsX } from './layout-svg.js'

const style = scoreLayoutConfig.staff

/** Measured page furniture, independent of the music engraving engine. */
export function staffHeader(score: ScoreDocument, width: number, measure: MeasureText, transpose = 0) {
  const metrics = new Map<string, ReturnType<MeasureText>>()
  const cachedMeasure: MeasureText = (...args) => {
    const key = JSON.stringify(args)
    let value = metrics.get(key)
    if (!value) { value = measure(...args); metrics.set(key, value) }
    return value
  }
  // Line wrapping and text metrics are independent of the fitted gap.
  // Only vertical placement and credit conflicts change during pagination.
  const content = numberedHeaderContent(score)
  const measurer = {
    measureText: (text: string, style: { fontSize: number; fontWeight: number }) => ({
      w: cachedMeasure(text, style.fontSize, style.fontWeight === scoreLayoutConfig.fonts.boldWeight).width,
    }),
  }
  const wrap = (text: string, size: number) =>
    numberedHeadingLines(text, width - style.headerWrapInset, size, measurer, scoreLayoutConfig.fonts.regularWeight)
  const titleMeasurer = { measureText: (text: string, style: { fontSize: number }) => ({ w: cachedMeasure(text, style.fontSize, SCORE_TITLE_WEIGHT === scoreLayoutConfig.fonts.boldWeight, false, SCORE_TITLE_FONT).width }) }
  const titleLines = numberedHeadingLines(score.title, width - style.headerWrapInset, style.title, titleMeasurer, SCORE_TITLE_WEIGHT)
  const subtitles = content.subtitles.map(text => wrap(text, style.subtitle))
  const credits = [...content.credits, ...(score.arranger ? [`${score.arranger} 编曲`] : [])]
  const lines = credits.flatMap(text => wrap(text, style.credit))
  const target = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][((transpose % 12) + 12) % 12]!
  const labels = sectionOrderLabels(score, key => keyLabel(transpose ? sectionVisitKey(key, 'C', target) : key)) ?? []
  const atRowGap = (rowGap: number, draw = true) => {
    const h = rowGap / 6
    const children: XmlNode[] = [], bounds: Ink[] = []
    const put = (text: string, x: number, top: number, size: number, anchor = 'start', bold = false, family = SCORE_TEXT_FONT) => {
      const metrics = cachedMeasure(text, size, family === SCORE_TITLE_FONT ? SCORE_TITLE_WEIGHT === scoreLayoutConfig.fonts.boldWeight : bold, false, family),
        left = x - (anchor === 'middle' ? metrics.width / 2 : anchor === 'end' ? metrics.width : 0)
      const ink = {
        left: left + metrics.left,
        right: left + metrics.right,
        top,
        bottom: top + metrics.ascent + metrics.descent,
      }
      if (draw) children.push(
        element(
          'text',
          {
            x: String(x),
            y: String(top + metrics.ascent),
            'font-size': String(size),
            'font-family': family,
            'font-weight': String(scoreLayoutConfig.fonts.textWeight),
            ...(family === SCORE_TITLE_FONT ? { 'font-weight': String(SCORE_TITLE_WEIGHT), 'font-synthesis': 'none', 'data-m3n-role': 'title' } : {}),
            'text-anchor': anchor,
            ...(bold ? { 'font-weight': String(scoreLayoutConfig.fonts.boldWeight) } : {}),
          },
          [text],
        ),
      )
      bounds.push(ink)
      return ink
    }
    let y = 0
    for (const [index, line] of titleLines.entries()) {
      put(line, width / 2, index * style.title, style.title, 'middle', false, SCORE_TITLE_FONT)
    }
    const titleBottom = bounds.at(-1)?.bottom ?? 0
    y = titleBottom + 2 * h
    for (const lines of subtitles) {
      const top = y
      for (const [index, line] of lines.entries()) {
        const ink = put(line, width / 2, top + index * style.subtitle, style.subtitle, 'middle')
        y = Math.max(ink.bottom, top + (index + 1) * style.subtitle)
      }
      y += h
    }
    // Reserve the full title band. Credits can share space with subtitles only.
    let depth = 0
    const rows = lines.map(line => {
      const metrics = cachedMeasure(line, style.credit, false, false, SCORE_TEXT_FONT)
      const x = width - metrics.width
      const ink = { left: x + metrics.left, right: x + metrics.right, top: depth, bottom: depth + metrics.ascent + metrics.descent }
      depth = ink.bottom + h
      return { line, ink }
    })
    let creditY = scoreHeaderCreditTop(titleBottom, bounds.slice(0, titleLines.length), rows.map(row => row.ink), 2 * h)
    const conflicts = rows.flatMap(({ ink }) => bounds.slice(titleLines.length).filter(box => overlapsX(ink, box, 2 * h))
      .map(box => ({ start: box.top - h - ink.bottom, end: box.bottom + h - ink.top })))
    for (const { start, end } of conflicts.sort((a, b) => a.start - b.start))
      if (creditY > start && creditY < end) creditY = end
    for (const { line, ink } of rows) put(line, width, creditY + ink.top, style.credit, 'end')
    y = Math.max(0, ...bounds.map(ink => ink.bottom))
    if (labels.length) {
      let x = 0,
        rowTop = y + 4 * h,
        rowHeight = 0
      const prefix = put('演奏顺序：', x, rowTop, style.text)
      x = prefix.right + style.orderItemGap
      rowHeight = prefix.bottom - rowTop
      for (const [index, label] of labels.entries()) {
        // Long labels wrap inside their own frame; arrows stay vector paths.
        const lines = numberedHeadingLines(label, width - style.orderArrowAdvance - 2 * style.orderFramePadding, style.text, measurer, scoreLayoutConfig.fonts.boldWeight),
          metrics = lines.map((line) => cachedMeasure(line, style.text, true))
        const w = Math.max(...metrics.map((m) => m.width)) + 2 * style.orderFramePadding,
          h = metrics.reduce((n, m) => n + m.ascent + m.descent + style.orderFramePadding, style.orderFramePadding)
        if (x + w + (index ? style.orderArrowAdvance : 0) > width && x > 0) {
          rowTop += rowHeight + 4 * h
          x = 0
          rowHeight = 0
        }
        if (index) {
          const end = x + style.orderArrowWidth,
            middle = rowTop + style.orderArrowHeight
          const radius = style.frameStroke / 2
          bounds.push({ left: x - radius, right: end + radius, top: middle - style.orderArrowTip - radius, bottom: middle + style.orderArrowTip + radius })
          if (draw) children.push(
            element('path', {
              d: `M${x} ${middle} H${end} M${end - style.orderArrowTip} ${middle - style.orderArrowTip} L${end} ${middle} L${end - style.orderArrowTip} ${middle + style.orderArrowTip}`,
              stroke: '#000',
              'stroke-width': String(style.frameStroke),
              fill: 'none',
              'data-m3n-role': 'order-arrow',
            }),
          )
          x += style.orderArrowAdvance
        }
        bounds.push({ left: x, right: x + w, top: rowTop, bottom: rowTop + h })
        if (draw) children.push(
          element('rect', {
            x: String(x + style.frameStroke / 2),
            y: String(rowTop + style.frameStroke / 2),
            width: String(w - style.frameStroke),
            height: String(h - style.frameStroke),
            fill: 'none',
            stroke: '#000',
            'stroke-width': String(style.frameStroke),
          }),
        )
        let top = rowTop + style.orderFramePadding
        for (const line of lines) {
          const ink = put(line, x + style.orderFramePadding, top, style.text, 'start', true)
          top = ink.bottom + style.orderFramePadding
        }
        x += w + style.orderItemGap
        rowHeight = Math.max(rowHeight, h)
      }
      y = rowTop + rowHeight
    }
    return { ink: bounds, height: bounds.length ? Math.max(labels.length ? y : 0, ...bounds.map(ink => ink.bottom)) : 0, node: element('g', { 'data-m3n-role': 'header' }, children) }
  }
  return { ...atRowGap(scoreVerticalSpacing('staff').minimum), atRowGap: (gap: number) => atRowGap(gap),
    geometryAtGap: (gap: number) => atRowGap(gap, false),
    heightAtGap: (gap: number) => atRowGap(gap, false).height }
}
