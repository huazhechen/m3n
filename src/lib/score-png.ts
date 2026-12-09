import type { ScoreDocument } from '@m3n/notation'
import { downloadBlob, renderScoreCanvas, encodeScorePng, scoreFileName, frameScoreImage } from '@m3n/score-renderer/view'
import { renderScoreImage, type ScoreDisplaySettings } from './render-score'

export async function downloadScorePng(score: ScoreDocument, title: string, scoreUrl: string, settings: ScoreDisplaySettings, signal: AbortSignal) {
  const pages = await renderScoreImage(score, settings, signal)
  signal.throwIfAborted()
  if (!pages.length) throw new Error('当前没有可导出的乐谱。')
  const image = frameScoreImage(pages, .06, scoreUrl)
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
