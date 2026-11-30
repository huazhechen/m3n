// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { widthCacheVersion } from '../../tools/width-cache-version'

it('fingerprints actual code, fonts and layout inputs without relying on Git HEAD', () => {
  const root = mkdtempSync(join(tmpdir(), 'm3n-width-version-'))
  try {
    for (const directory of ['src', 'tools', 'config', 'packages/notation/src', 'packages/numbered-notation/src/layout', 'packages/score-renderer/src']) mkdirSync(join(root, directory), { recursive: true })
    writeFileSync(join(root, 'package-lock.json'), '{}')
    writeFileSync(join(root, 'vite.config.ts'), 'config')
    let previous = widthCacheVersion(root)
    for (const file of ['src/render.ts', 'packages/numbered-notation/src/layout/width-search.mjs', 'config/layout.json', 'packages/notation/src/parser.ts', 'packages/numbered-notation/src/font.ttf', 'packages/score-renderer/src/engraving.ts', 'package-lock.json', 'vite.config.ts']) {
      writeFileSync(join(root, file), 'updated')
      const next = widthCacheVersion(root)
      expect(next, file).not.toBe(previous)
      expect(widthCacheVersion(root)).toBe(next)
      previous = next
    }
    writeFileSync(join(root, 'src/irrelevant.test.ts'), 'test only')
    expect(widthCacheVersion(root)).toBe(previous)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
