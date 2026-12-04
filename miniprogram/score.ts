import { analyzeM3N } from '@m3n/notation'
import { gunzipSync, strFromU8 } from 'fflate'
import { loadCatalog } from './library.js'

export { scoreDisplayDocument } from '../src/lib/score-display-document.js'

declare const wx: { getFileSystemManager(): { readFileSync(path: string): ArrayBuffer } }

let sourcesRequest: Promise<Record<string, string>> | undefined
export async function readScore(slug: string) {
  const catalog = await loadCatalog()
  const entry = catalog.scores.find(score => score.slug === slug)
  if (!entry) throw new Error('曲目不存在。')
  sourcesRequest ??= Promise.resolve().then(() => {
    const bytes = wx.getFileSystemManager().readFileSync('library/scores.gz.br')
    return JSON.parse(strFromU8(gunzipSync(new Uint8Array(bytes)))) as Record<string, string>
  }).catch(error => { sourcesRequest = undefined; throw error })
  const source = (await sourcesRequest)[entry.sourcePath]
  if (typeof source !== 'string') throw new Error('曲目源文件缺失。')
  return analyzeM3N(source).score
}

export { compileScorePerformance as compilePlayback } from '@m3n/notation'
