// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ cjk: vi.fn(), load: vi.fn() }))
vi.mock('@m3n/numbered-notation/fonts', () => ({
  scoreDisplayFonts: [
    { file: 'Barlow.ttf', webUrl: '/latin.woff2', characters: 'abc:/.', weight: 500 },
    { file: 'Bravura.ttf', webUrl: '/music.woff2', characters: '♯' },
  ], scoreCjkFont: mocks.cjk, loadScoreFont: mocks.load,
}))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); vi.resetModules() })

it('embeds only western and music fonts for system text and an archived-family ASCII footer', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))))
  const { embedScoreImageFonts } = await import('./score-image-fonts')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.innerHTML = '<text font-family="system-ui">任意文字🦋</text><text font-family="Noto Sans SC">abc</text>'
  await embedScoreImageFonts(svg)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(svg.querySelector('style')?.textContent).toContain('data:font/woff2;base64,AQID')
  expect(svg.querySelectorAll('text')).toHaveLength(2)
  expect(mocks.cjk).not.toHaveBeenCalled()
  expect(mocks.load).not.toHaveBeenCalled()
  await embedScoreImageFonts(svg.cloneNode(true) as SVGSVGElement)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('retries failed font embedding', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('fail', { status: 503 }))
    .mockImplementation(async () => new Response(new Uint8Array([1]))))
  const { embedScoreImageFonts } = await import('./score-image-fonts')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  await expect(embedScoreImageFonts(svg)).rejects.toThrow('字体加载失败')
  expect(svg.querySelector('style')).toBeNull()
  await embedScoreImageFonts(svg)
  expect(svg.querySelector('style')).not.toBeNull()
})
