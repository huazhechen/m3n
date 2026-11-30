// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { widthCacheVersion } from '../../tools/width-cache-version'

it('fingerprints actual code, fonts and layout inputs without relying on Git HEAD', () => {
  const root = mkdtempSync(join(tmpdir(), 'm3n-width-version-'))
  try {
    for (const directory of ['src/lib', 'tools', 'config', 'packages/notation/src', 'packages/numbered-notation/src/layout', 'packages/score-renderer/src/staff']) mkdirSync(join(root, directory), { recursive: true })
    writeFileSync(join(root, 'package-lock.json'), '{}')
    const inputs = ['src/lib/render-score.ts', 'src/lib/score-width-key.ts', 'src/lib/renderer-settings.ts', 'tools/score-width-generation.ts', 'tools/width-cache-version.ts', 'packages/numbered-notation/src/layout/width-search.mts', 'packages/notation/src/parser.ts', 'packages/numbered-notation/src/font.ttf', 'packages/score-renderer/src/staff/staff-score.ts', 'package-lock.json']
    for (const file of inputs) writeFileSync(join(root, file), 'initial')
    let previous = widthCacheVersion(root)
    for (const file of inputs) {
      writeFileSync(join(root, file), 'updated')
      const next = widthCacheVersion(root)
      expect(next, file).not.toBe(previous)
      expect(widthCacheVersion(root)).toBe(next)
      previous = next
    }
    for (const file of ['src/irrelevant.test.ts', 'src/interface.ts', 'config/layout.json', 'vite.config.ts']) {
      writeFileSync(join(root, file), 'unrelated')
      expect(widthCacheVersion(root)).toBe(previous)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
