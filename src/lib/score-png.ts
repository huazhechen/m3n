import type { ScoreDocument } from '@m3n/notation'
import { downloadBlob, renderScoreCanvas, encodeScorePng, scoreFileName, frameScoreImage } from '@m3n/score-renderer/view'
import { SCALE_DEGREE_COLORS } from './scale-degree-colors'
import { renderScoreImage, type ScoreDisplaySettings } from './render-score'

export async function downloadScorePng(score: ScoreDocument, title: string, scoreUrl: string, settings: ScoreDisplaySettings, signal: AbortSignal) {
  const pages = await renderScoreImage(score, settings, signal)
  signal.throwIfAborted()
  if (!pages.length) throw new Error('当前没有可导出的乐谱。')
  const image = frameScoreImage(pages, .06, scoreUrl)
  // The standalone SVG has no reader CSS. Staff glyphs can override their group's fill.
  if (settings.degreeColors) {
    for (const node of image.querySelectorAll('[data-m3n-degree]')) {
      const degree = Number(node.getAttribute('data-m3n-degree')) as keyof typeof SCALE_DEGREE_COLORS
      const color = SCALE_DEGREE_COLORS[degree]
      if (!color) continue
      node.setAttribute('fill', color)
      for (const text of node.querySelectorAll('text')) text.setAttribute('fill', color)
    }
  }
  const canvas = await renderScoreCanvas(image, image.viewBox.baseVal.width, 4, signal)
  try {
    const blob = await encodeScorePng(canvas, signal)
    signal.throwIfAborted()
    downloadBlob(blob, `${scoreFileName(title)}.png`)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
