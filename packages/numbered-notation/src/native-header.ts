import { scoreHeaderCreditTop } from './layout/policy.js'
import { SCORE_NUMBER_FONT, SCORE_TEXT_FONT, SCORE_TEXT_WEIGHT, SCORE_TITLE_FONT, SCORE_TITLE_WEIGHT } from './font-family.js'
import { scoreLayoutConfig } from './score-layout-config.js'
import { nativeMusicAxis } from './native-axis.js'
import { numberedHeaderContent } from './header-content.js'
import { nativeHeaderGap, nativeStyle } from './native-style.js'
import { NativeSymbols, attrs, n } from './native-symbols.js'
import { nativeSvgInk, nativeSvgPieces, prepareNativeSvgTextInk, translateNativeInk, unionNativeInk } from './native-ink.js'
import { measureNativeControl, measureNativeTempo } from './native-controls.js'
import { nativeDisplayPitch } from './native-model.js'
import { numberedPitchRange } from './pitch-range.js'
import { transposedNumberedKeyLabel } from './numbered-pitch.js'
import { sectionOrderLabels, type ScoreDocument } from '@m3n/notation'
import type { TextMeasurer } from './native-measure.js'
import { numberedOrderLines } from './order-lines.js'
import { numberedHeadingLines as wrapNativeText } from './header-text.js'
import { designTextStyle } from './font-design.js'

export type NativeOrderItem = { text: string; framed: boolean; x: number; y: number; width: number; height: number; baseline: number; textInset: number }
export { wrapNativeText }
/** Scoped to one candidate and font state; never stores placed header output. */
export type NativeHeaderPreparation = Map<string, unknown>

/** Shared measured geometry for header painting and the first system's position. */
export function nativeHeaderGeometry(document: ScoreDocument, width: number, margin: number, measurer: TextMeasurer, minimumCoreGap = nativeHeaderGap(), options: {fixedDo?:boolean;transpose?:number;tempoScale?:number;minimumNoteGap?:number} = {}, preparation?: NativeHeaderPreparation, commonPreparation?: NativeHeaderPreparation, numeric = false) {
  const h = minimumCoreGap / 4
  const once = <T>(key: string, create: () => T): T => {
    if (!preparation) return create()
    if (preparation.has(key)) return preparation.get(key) as T
    const value = create(); preparation.set(key,value); return value
  }
  const common = <T>(key: string, create: () => T): T => {
    if (!commonPreparation) return once(key, create)
    if (commonPreparation.has(key)) return commonPreparation.get(key) as T
    const value = create(); commonPreparation.set(key, value); return value
  }
  // Only immutable fragments are retained. Gap-dependent placement still uses
  // the painter's rounded coordinates and the same nested translation order.
  const pieces = (svg: string) => nativeSvgPieces(svg, measurer)
  const shifted = (ink: ReturnType<typeof pieces>, y: number) => ink.map(box => translateNativeInk(box, 0, Number(n(y))))
  const available = width - 2 * margin
  const titleMeasurer: TextMeasurer = { measureText: (text, style) => measurer.measureText(text, { ...style, fontFamily: SCORE_TITLE_FONT, fontWeight: SCORE_TITLE_WEIGHT }) }
  const title = once('title',()=>wrapNativeText(document.title, available - nativeStyle.headerWrapInset, nativeStyle.title, titleMeasurer, SCORE_TITLE_WEIGHT))
  const headerContent = common('content',()=>numberedHeaderContent(document))
  const subtitleBlocks = once('subtitles',()=>headerContent.subtitles.map(text => wrapNativeText(text, available - nativeStyle.headerWrapInset, nativeStyle.subtitle, measurer)))
  const subtitle = subtitleBlocks.flat()
  const painter = new NativeSymbols(measurer)
  const textBlock = (lines: string[], size: number, weight = SCORE_TEXT_WEIGHT, family = SCORE_TEXT_FONT, advance = nativeStyle.subtitleLineHeight) => once(JSON.stringify([lines,size,weight,family,advance]), () => {
    if (!lines.length) return { rows: [], height: 0 }
    const metrics = lines.map(text => measurer.measureText(text, { fontSize: size, fontFamily: family, fontWeight: weight }))
    const top = Math.min(...metrics.map((m, index) => index * advance - m.baseline))
    const bottom = Math.max(...metrics.map((m, index) => index * advance - m.baseline + m.h))
    return { rows: lines.map((text, index) => ({ text, baseline: index * advance - top })), height: bottom - top }
  })
  const titleBlock = textBlock(title, nativeStyle.title, SCORE_TITLE_WEIGHT, SCORE_TITLE_FONT, nativeStyle.titleLineHeight), titleRows = titleBlock.rows
  let subtitleHeight = 0
  const subtitleRows = subtitleBlocks.flatMap((lines, index) => {
    const block = textBlock(lines, nativeStyle.subtitle)
    const top = subtitleHeight + (index ? h : 0)
    subtitleHeight = top + block.height
    return block.rows.map(row => ({ ...row, baseline: top + row.baseline }))
  })
  const titleHeight = titleBlock.height
  const creditBounds: { left: number; right: number; top: number; bottom: number }[] = []
  let creditBottom = 0
  const creditPieces: ReturnType<typeof pieces> = []
  const creditSvg = headerContent.credits.map((text, index) => {
    const { raw, ink, painted } = once(`credit:${index}`, () => {
      const raw = painter.text(text, width - margin, 0, nativeStyle.credit, SCORE_TEXT_FONT, { 'text-anchor': 'end' })
      return { raw, ink: nativeSvgInk(raw, measurer), painted: pieces(raw) }
    })
    const y = creditBottom + (index ? h : 0) - ink.top
    creditBounds.push({ left: ink.left, right: ink.right, top: y + ink.top, bottom: y + ink.bottom })
    creditBottom = y + ink.bottom
    creditPieces.push(...shifted(painted, y))
    return numeric ? '' : `<g transform="translate(0 ${n(y)})">${raw}</g>`
  }).join('')
  const creditsHeight = creditBottom
  const signatures = common('signatures', () => {
    const signatures = [measureNativeControl('key', options.fixedDo ? '1=C' : transposedNumberedKeyLabel(document.key,options.transpose), measurer), measureNativeControl('meter', `${document.meterCount}/${document.meterUnit}`, measurer)]
  if (document.hasExplicitTempo) {
    signatures.push(measureNativeTempo({ unit: document.meterUnit, bpm: document.tempo * document.meterUnit / 4 * (options.tempoScale ?? 1) }, measurer))
  }
    return signatures
  })
  let signatureX = margin
  const signaturePieces = signatures.map(control => { const raw = once(`signature:${signatureX}`, () => painter.control(control, signatureX)); signatureX += control.width + nativeStyle.signatureItemGap; return raw })
  const signaturePainted = signaturePieces.flatMap(piece => once(`signature-ink:${piece}`, () => pieces(piece)))
  const range = common('pitch-range', () => numberedPitchRange(document, options))
  if (range) {
    const preparedRange = once(`range:${options.minimumNoteGap ?? nativeStyle.minimumNoteGap}`, () => {
      const size = nativeStyle.text
      const axis = nativeMusicAxis(measurer)
      const pitchBaseline = axis - nativeMusicAxis(measurer, size)
      const rawPitch = (value:string) => painter.pitch(nativeDisplayPitch(value),0,pitchBaseline,size)
      const low = once('low-svg',()=>rawPitch(range[0])), high = once('high-svg',()=>rawPitch(range[1]))
      const lowInk = once('low-ink',()=>nativeSvgInk(low,measurer)), highInk = once('high-ink',()=>nativeSvgInk(high,measurer))
      const separatorMetrics = measurer.measureText('~', { fontSize: size, fontFamily: SCORE_NUMBER_FONT })
      // Display-only notes reserve the measured numeral body, including its
      // advance bearings; zero-duration cells use the minimum clearance.
      const zero = measurer.measureText('0', { fontSize: size, fontFamily: SCORE_NUMBER_FONT })
      const gap = (options.minimumNoteGap ?? nativeStyle.minimumNoteGap) * 0.1
      const separator = painter.text('~',0,axis + separatorMetrics.baseline - separatorMetrics.h / 2,size,SCORE_NUMBER_FONT)
      const place = (svg:string,x:number,role?:string) => `<g${role ? ` data-m3n-role="pitch-range-${role}"` : ''} transform="translate(${n(x)} 0)">${svg}</g>`
      const label = '音域：'
      const labelMetrics = measurer.measureText(label, { fontSize: size, fontFamily: SCORE_TEXT_FONT })
      let rangeSvg = painter.text(label,0,axis + labelMetrics.baseline - labelMetrics.h / 2,size,SCORE_TEXT_FONT, { 'data-m3n-role': 'pitch-range-label' })
      let x = Math.max(labelMetrics.w, labelMetrics.advance ?? 0)+gap-Math.min(lowInk.left, -zero.w / 2)
      rangeSvg += place(low,x,'low')
      x += Math.max(lowInk.right, zero.w / 2)+gap
      rangeSvg += place(separator,x)
      x += (separatorMetrics.advance ?? separatorMetrics.w)+gap-Math.min(highInk.left, -zero.w / 2)
      rangeSvg += place(high,x,'high')
      const rangeInk = nativeSvgInk(rangeSvg, measurer)
      const wrap = signatureX + rangeInk.right > width - margin
      const rangeX = wrap ? margin : signatureX
      return { rangeSvg, rangeInk, rangeX, wrap, signatureBottom: nativeSvgInk(signaturePieces.join(''), measurer).bottom, painted: pieces(rangeSvg) }
    })
    const { rangeSvg, rangeInk, rangeX, wrap, signatureBottom, painted } = preparedRange
    const rangeY = wrap ? signatureBottom + h - rangeInk.top : 0
    if (!numeric) signaturePieces.push(`<g data-m3n-role="pitch-range" transform="translate(${n(rangeX)} ${n(rangeY)})">${rangeSvg}</g>`)
    signaturePainted.push(...painted.map(box => translateNativeInk(box, Number(n(rangeX)), Number(n(rangeY)))))
  }
  const signatureSvg = signaturePieces.join('')
  const signatureInk = signaturePainted.length ? unionNativeInk(signaturePainted) : { left: 0, right: 0, top: 0, bottom: 0 }
  const signaturesHeight = signatureInk.bottom - signatureInk.top
  const titleSvg = once('title-svg', () => titleRows.map(row => painter.text(row.text, width / 2, margin + row.baseline, nativeStyle.title, SCORE_TITLE_FONT, { 'text-anchor': 'middle', 'font-weight': SCORE_TITLE_WEIGHT, 'font-synthesis': 'none', 'data-m3n-role': 'title' })).join(''))
  const titleInk = once('title-ink', () => pieces(titleSvg))
  const titleBottom = margin + titleHeight
  const sideTop = titleBottom + (titleHeight ? (4 * h) : 0)
  const subtitleTop = titleBottom + (titleHeight ? (2 * h) : 0)
  const subtitleSvg = numeric ? '' : subtitleRows.map(row => painter.text(row.text, width / 2, subtitleTop + row.baseline,
    nativeStyle.subtitle, SCORE_TEXT_FONT, { 'text-anchor': 'middle', 'data-m3n-role': 'subtitle' })).join('')
  const subtitlePieces = numeric ? subtitleRows.map(row => {
    const { left, right, baseline, height } = once(`subtitle-ink:${row.text}`, () => prepareNativeSvgTextInk(
      painter.text(row.text, width / 2, 0, nativeStyle.subtitle, SCORE_TEXT_FONT, { 'text-anchor': 'middle' }), measurer))
    // Round the new text origin before applying the font's vertical offsets.
    const origin = n(subtitleTop + row.baseline)
    const top = (origin === 0 ? 0 : origin) - baseline
    return { left, right, top, bottom: top + height }
  }) : pieces(subtitleSvg)
  const centerBounds = subtitlePieces.filter(ink => ink.right > ink.left && ink.bottom > ink.top).map(ink => ({ ...ink, top: ink.top - sideTop, bottom: ink.bottom - sideTop }))
  const signatureBounds = signaturePainted.map(ink => ({
    ...ink, top: ink.top - signatureInk.top, bottom: ink.bottom - signatureInk.top,
  }))
  type Bounds = { left: number; right: number; top: number; bottom: number }
  const centeredGap = (2 * h)
  const forbidden = (moving: Bounds[], obstacles: Bounds[], centered = false) => moving.flatMap(ink => obstacles.flatMap(other =>
    ink.right + nativeStyle.text > other.left + 1e-6 && other.right + (centered ? nativeStyle.text : 0) > ink.left + 1e-6
      ? [{ start: other.top - ink.bottom - (centered ? centeredGap : 0), end: other.bottom + (centered ? centeredGap : h) - ink.top }] : []))
  const minimumOffset = (intervals: { start: number; end: number }[], offset = 0) => {
    for (const interval of intervals.sort((a, b) => a.start - b.start)) {
      if (offset > interval.start + 1e-6 && offset < interval.end - 1e-6) offset = interval.end
    }
    return offset
  }
  const creditTop = scoreHeaderCreditTop(titleBottom, titleInk, creditBounds, centeredGap)
  const creditOffset = minimumOffset(forbidden(creditBounds, centerBounds, true), creditTop - sideTop)
  const signatureOffset = minimumOffset([...forbidden(signatureBounds, centerBounds, true),
    ...forbidden(signatureBounds, creditBounds.map(ink => ({ ...ink, top: ink.top + creditOffset, bottom: ink.bottom + creditOffset })))])
  const subtitleBottom = subtitleTop - sideTop + subtitleHeight
  const sidesHeight = Math.max(0, subtitleBottom, creditOffset + creditsHeight, signatureOffset + signaturesHeight)
  const signaturesTop = sideTop + signatureOffset
  const creditsTop = sideTop + creditOffset
  const orderRows: { top: number; height: number; items: NativeOrderItem[] }[] = []
  let orderBottom = sideTop + sidesHeight
  const labels = common('order-labels', () => sectionOrderLabels(document,key=>transposedNumberedKeyLabel(key,options.transpose).replaceAll('#','♯').replaceAll('b','♭')))
  for (const [index, names] of once('order-lines', () => numberedOrderLines(labels, available, measurer, nativeStyle.text)).entries()) {
    const measured = once(`order-metrics:${index}`, () => {
      const labels = [{ text: index ? '→' : '演奏顺序：', framed: false }, ...names.flatMap((name, index) => [
        ...(index ? [{ text: '→', framed: false }] : []), { text: name, framed: true },
      ])]
      return labels.map(item => ({ ...item, metrics: measurer.measureText(item.text, { fontSize: nativeStyle.text, fontFamily: SCORE_TEXT_FONT, fontWeight: item.framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT }) }))
    })
    const height = Math.max(...measured.map(item => item.metrics.h + (item.framed ? nativeStyle.text * (7 / 16) : 0)))
    const top = orderBottom + minimumCoreGap
    let x = margin
    const items = measured.map(item => {
      const padding = item.framed ? nativeStyle.text * (3.5 / 16) : 0, itemHeight = item.metrics.h + padding * 2
      const y = top + (height - itemHeight) / 2
      const left = item.framed ? Math.min(0, item.metrics.inkLeft ?? 0) : 0
      const contentWidth = item.framed ? Math.max(item.metrics.w, item.metrics.inkRight ?? item.metrics.w) - left : item.metrics.w
      const placed = { text: item.text, framed: item.framed, x, y, width: contentWidth + padding * 2, height: itemHeight, baseline: y + padding + item.metrics.baseline, textInset: padding - left }
      x += placed.width + nativeStyle.text * 0.25
      return placed
    })
    orderRows.push({ top, height, items }); orderBottom = top + height
  }
  const orderHeight = orderBottom - (sideTop + sidesHeight)
  let svg = numeric ? '' : titleSvg + subtitleSvg
    + `<g transform="translate(0 ${n(creditsTop)})">${creditSvg}</g>`
    + `<g transform="translate(0 ${n(signaturesTop - signatureInk.top)})">${signatureSvg}</g>`
  const blocks = [{height:sideTop+sidesHeight-margin,svg:numeric ? '' : `<g transform="translate(0 ${n(-margin)})">${svg}</g>`,
    ink: shifted([...titleInk, ...subtitlePieces,
      ...shifted(creditPieces, creditsTop), ...shifted(signaturePainted, signaturesTop - signatureInk.top)], -margin) }]
  let orderIndex = 0
  for (const row of orderRows) {
    // The browser paints each order label as one unanchored text node,
    // plus an optional stroked frame. Mirror SVG coordinate rounding and
    // synthetic bold's stroke before applying the row's outer translation.
    if (numeric) {
      const ink: ReturnType<typeof pieces> = []
      for (const item of row.items) {
        if (item.framed) {
          const stroke = nativeStyle.frameStroke, half = n(stroke) / 2
          const x = n(item.x + stroke / 2), y = n(item.y + stroke / 2)
          ink.push({ left: x - half, right: x + n(item.width - stroke) + half,
            top: y - half, bottom: y + n(item.height - stroke) + half })
        }
        const metrics = once(`order-ink:${item.framed}:${item.text}`, () => measurer.measureText(item.text, {
          fontSize: nativeStyle.text, fontFamily: SCORE_TEXT_FONT, fontStyle: 'normal',
          fontWeight: !measurer.designMetrics && item.framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT,
        }))
        const x = n(item.x + item.textInset), top = n(item.baseline) - metrics.baseline
        const half = measurer.designMetrics && item.framed ? n(nativeStyle.text * designTextStyle.boldStrokeEm) / 2 : 0
        ink.push({ left: x + (metrics.inkLeft ?? 0) - half, right: x + (metrics.inkRight ?? metrics.w) + half,
          top: top - half, bottom: top + (metrics.inkBottom ?? metrics.h) + half })
      }
      blocks.push({ height: row.height, svg: '', ink: shifted(ink, -row.top) })
      continue
    }
    let rowSvg = ''
    for (const item of row.items) {
      if (item.framed) rowSvg += `<g data-m3n-order-index="${orderIndex++}">`
      if (item.framed) rowSvg += `<rect${attrs({ x: item.x + nativeStyle.frameStroke / 2, y: item.y + nativeStyle.frameStroke / 2, width: item.width - nativeStyle.frameStroke, height: item.height - nativeStyle.frameStroke, fill: 'none', stroke: '#000', 'stroke-width': nativeStyle.frameStroke })}/>`
      rowSvg += painter.text(item.text, item.x + item.textInset, item.baseline, nativeStyle.text, SCORE_TEXT_FONT, {
        'font-weight': item.framed ? scoreLayoutConfig.fonts.boldWeight : SCORE_TEXT_WEIGHT,
        'data-m3n-role': item.framed ? 'order' : item.text === '→' ? 'order-arrow' : 'order-prefix',
      })
      if (item.framed) rowSvg += '</g>'
    }
    svg += rowSvg
    blocks.push({height:row.height,svg:`<g transform="translate(0 ${n(-row.top)})">${rowSvg}</g>`, ink: shifted(pieces(rowSvg), -row.top)})
  }
  return { svg, blocks, title, subtitle, titleTop: margin, titleBottom, sidesTop: sideTop, subtitleTop, signaturesTop, creditsTop, sidesBottom: sideTop + sidesHeight,
    orderRows, height: sideTop - margin + sidesHeight + minimumCoreGap + orderHeight }
}
