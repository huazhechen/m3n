import { scoreDisplayFonts, scoreCjkFont, loadScoreFont, type ScoreFontResource } from '@m3n/numbered-notation/fonts'
import { SCORE_CJK_FONT, SCORE_LATIN_FONT, SCORE_MUSIC_FONT } from '@m3n/numbered-notation'

const styles = new Map<string, Promise<string>>()
function fontStyle(font: ScoreFontResource) {
  let pending = styles.get(font.file)
  if (!pending) {
    pending = (async () => {
      const response = font.webUrl ? await fetch(font.webUrl) : undefined
      if (response && !response.ok) throw new Error('图片字体加载失败，请重试。')
      const bytes = response ? new Uint8Array(await response.arrayBuffer()) : await loadScoreFont(font)
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
      const family = font.file.startsWith('Barlow') ? SCORE_LATIN_FONT : font.file.startsWith('Bravura') ? SCORE_MUSIC_FONT : SCORE_CJK_FONT
      return `@font-face{font-family:${JSON.stringify(family)};font-weight:${font.weight ?? 400};font-style:${font.style ?? 'normal'};src:url("data:font/${font.webUrl ? 'woff2' : 'ttf'};base64,${btoa(binary)}")}`
    })().catch(error => { styles.delete(font.file); throw error })
    styles.set(font.file, pending)
  }
  return pending
}

/** SVG images cannot access the page's FontFaces; embed the same web fonts.
 * System text stays native and never requires font parsing or a Chinese download. */
export async function embedScoreImageFonts(svg: SVGSVGElement) {
  const fonts = [...scoreDisplayFonts]
  const text = [...svg.querySelectorAll('text')]
  const archivedText = text.filter(node => node.getAttribute('font-family')?.includes(SCORE_CJK_FONT)).map(node => node.textContent).join('')
  if ([...archivedText].some(char => !/\s/u.test(char) && !scoreDisplayFonts.some(font => font.characters.includes(char)))) {
    const scope = (svg.dataset.m3nFontScope ?? svg.querySelector<SVGSVGElement>('svg[data-m3n-font-scope]')?.dataset.m3nFontScope) as 'library' | 'works' | 'examples' | undefined
    fonts.push(scoreCjkFont(text.map(node => node.textContent).join(''), scope))
  }
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = (await Promise.all(fonts.map(fontStyle))).join('\n')
  svg.prepend(style)
}
