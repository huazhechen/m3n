import { analyzeM3N } from '@m3n/notation'
import { scoreDisplaySpacing } from '@m3n/numbered-notation/layout'
import type { NotationMode } from './renderer-settings'

/** Native beforeprint is synchronous. Prepare engines and fonts in advance. */
export async function prepareDocumentPrint(notationMode: NotationMode) {
  const layout = { naturalSpacing: true, paged: false }
  const fonts = import('@m3n/numbered-notation/fonts').then(module => module.prepareNumberedNotationFonts())
  const renderer = notationMode === 'staff'
    ? import('@m3n/score-renderer/staff').then(module => (source: string, width: number) =>
      module.createStaffScore(analyzeM3N(source).score, {
        width, ...layout, systemCjk: true, interactive: false, ...scoreDisplaySpacing('staff', false),
      })(false))
    : import('@m3n/numbered-notation').then(module => (source: string, width: number) =>
      module.NumberedNotationScore.create(analyzeM3N(source).score).render({
        width, ...layout, systemCjk: true, fixedDo: notationMode === 'fixed', ...scoreDisplaySpacing('numbered', false),
      }).join(''))
  const [draw] = await Promise.all([renderer, fonts])
  return (source: string, width: number) => {
    const host = document.createElement('div')
    host.className = 'document-example-print'
    const pages = draw(source, width)
    if (typeof pages === 'string') host.innerHTML = pages
    else host.append(...pages)
    const pre = document.createElement('pre')
    const code = document.createElement('code')
    code.textContent = source
    pre.append(code)
    host.append(pre)
    return host
  }
}
