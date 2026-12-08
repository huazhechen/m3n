import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import fontkit from '@pdf-lib/fontkit'

/** Read the host's selected CJK face for offline, non-browser outline measurements. */
export function systemScoreFont() {
  const [path, index = '0'] = process.env.M3N_SYSTEM_CJK_FONT
    ? [process.env.M3N_SYSTEM_CJK_FONT, process.env.M3N_SYSTEM_CJK_FONT_INDEX]
    : execFileSync('fc-match', ['-f', '%{file}\n%{index}\n', 'sans-serif:lang=zh-cn'], { encoding: 'utf8' }).trimEnd().split('\n')
  const data = new Uint8Array(readFileSync(path))
  const fontIndex = Number(index)
  const opened = fontkit.create(data)
  const face = 'fonts' in opened ? opened.fonts[fontIndex] : opened
  if (!face?.hasGlyphForCodePoint('中'.codePointAt(0))) {
    throw new Error('找不到可用的系统中文字体，请安装中文字体或设置 M3N_SYSTEM_CJK_FONT。')
  }
  return { file: 'SystemCjk', url: '', data, fontIndex,
    characters: face.characterSet.map(code => String.fromCodePoint(code)).join(''),
    sha256: createHash('sha256').update(data).update(index).digest('hex') }
}
