import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { scoreCjkFont } from '../packages/numbered-notation/dist/fonts.js'

test('book cover and contents share the library TTF', () => {
  const plan = JSON.parse(readFileSync(new URL('../config/scorebook/editorial-plan.json', import.meta.url)))
  const text = plan.title + plan.sections.map(section => section.title).join('')
    + plan.entries.map(entry => entry.title).join('') + '目录演唱作词作曲编音域：→演奏顺序：'
  const font = scoreCjkFont(text, 'library')
  assert.equal(font.file, 'NotoSansSC-library.ttf')
  assert.equal(font.webUrl, undefined)
  for (const char of text + '0123456789–https://score.cheesefans.com/') {
    assert.ok(font.characters.includes(char), `Front font is missing ${char}`)
  }
})
